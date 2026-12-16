import type { ReadinessCheck } from "@/lib/health";
import { pingMongo } from "./mongo";

/**
 * Dependencias sin las que el servicio no puede atender peticiones. Para vigilar otra,
 * basta con añadir una entrada. Solo deben estar aquí las críticas: si una dependencia
 * opcional (un servicio externo con circuit breaker) cayera, el servicio no debería
 * dejar de recibir tráfico.
 */
export const readinessChecks: ReadinessCheck[] = [{ name: "mongodb", check: pingMongo }];
