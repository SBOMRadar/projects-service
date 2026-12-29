import {
  BadGatewayError,
  CircuitOpenError,
  GatewayTimeoutError,
  UpstreamUnavailableError,
} from "@/lib/errors";
import { metrics } from "@/lib/metrics";
import { circuitChanged } from "./observability";

export interface CircuitOptions {
  /** Proporción de fallos que hay que superar para abrir. */
  failureRatio: number;
  /** Intentos que tiene que haber en la ventana para poder abrir. */
  minimumAttempts: number;
  windowMs: number;
  openMs: number;
}

const DEFAULTS: CircuitOptions = {
  failureRatio: 0.5,
  minimumAttempts: 5,
  windowMs: 60_000,
  openMs: 30_000,
};

interface CircuitState {
  /** Intentos de la ventana, del más antiguo al más reciente. */
  outcomes: { at: number; failed: boolean }[];
  /** Cuándo se abrió; sin valor, el circuito está cerrado. */
  openedAt?: number;
  /** Hay un intento de prueba en curso. */
  probing: boolean;
}

/**
 * Next.js puede cargar un mismo módulo más de una vez, así que el estado vive en
 * `globalThis`. Se guardan solo datos: con una instancia de la clase, sus errores serían los
 * de otra copia del módulo y `instanceof` fallaría.
 */
const KEY = Symbol.for("projects-service.circuits");
const globalWithCircuits = globalThis as typeof globalThis & {
  [KEY]?: Map<string, CircuitState>;
};
const circuits = (globalWithCircuits[KEY] ??= new Map());

/** Solo para los tests: cierra todos los circuitos. */
export function resetCircuits(): void {
  circuits.clear();
}

/** Circuito de un servicio externo (RNF-08). Los clientes del mismo servicio lo comparten. */
export class CircuitBreaker {
  private readonly options: CircuitOptions;

  constructor(
    private readonly service: string,
    options: Partial<CircuitOptions> = {},
  ) {
    this.options = { ...DEFAULTS, ...options };
    // Para que el servicio aparezca en las métricas antes de su primer cambio de estado.
    if (!circuits.has(service)) metrics.upstreamCircuit.set({ service }, 0);
  }

  private get state(): CircuitState {
    let state = circuits.get(this.service);
    if (!state) {
      state = { outcomes: [], probing: false };
      circuits.set(this.service, state);
    }
    return state;
  }

  /** Hace el intento si el circuito lo permite y apunta cómo ha ido. */
  async run<T>(attempt: () => Promise<T>): Promise<T> {
    const state = this.state;
    const probe = state.openedAt !== undefined;
    if (state.openedAt !== undefined) this.allowProbe(state, state.openedAt);

    let failed: boolean | undefined;
    try {
      const result = await attempt();
      failed = false;
      return result;
    } catch (error) {
      if (error instanceof BadGatewayError || error instanceof GatewayTimeoutError) failed = true;
      // Un 429 significa que el servicio está vivo. Cualquier otro error (una cancelación de
      // quien llama) no dice nada de él.
      else if (error instanceof UpstreamUnavailableError) failed = false;
      throw error;
    } finally {
      if (probe) this.endProbe(state, failed);
      else if (failed !== undefined) this.record(state, failed);
    }
  }

  /** Con el circuito abierto, deja pasar un solo intento cuando ha pasado el tiempo. */
  private allowProbe(state: CircuitState, openedAt: number): void {
    const remainingMs = openedAt + this.options.openMs - Date.now();
    if (remainingMs > 0) {
      throw new CircuitOpenError(this.service, Math.ceil(remainingMs / 1000));
    }
    if (state.probing) throw new CircuitOpenError(this.service);
    state.probing = true;
    circuitChanged(this.service, "half-open");
  }

  private endProbe(state: CircuitState, failed: boolean | undefined): void {
    state.probing = false;
    if (failed === false) {
      state.openedAt = undefined;
      circuitChanged(this.service, "closed");
      return;
    }
    // Si la prueba se canceló, el circuito sigue como estaba.
    if (failed) state.openedAt = Date.now();
    circuitChanged(this.service, "open");
  }

  private record(state: CircuitState, failed: boolean): void {
    // Un intento que empezó antes de abrirse el circuito ya no cuenta.
    if (state.openedAt !== undefined) return;

    const now = Date.now();
    state.outcomes = state.outcomes.filter(({ at }) => now - at < this.options.windowMs);
    state.outcomes.push({ at: now, failed });

    const { length } = state.outcomes;
    const failures = state.outcomes.filter((outcome) => outcome.failed).length;
    if (length >= this.options.minimumAttempts && failures / length > this.options.failureRatio) {
      state.openedAt = now;
      // Al cerrarse se empieza de cero.
      state.outcomes = [];
      circuitChanged(this.service, "open");
    }
  }
}
