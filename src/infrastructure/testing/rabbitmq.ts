import { RabbitMQContainer, type StartedRabbitMQContainer } from "@testcontainers/rabbitmq";

/** La misma imagen que `docker-compose.yml`: los reintentos retardados exigen la 4.3 o superior. */
const IMAGE = "rabbitmq:4.3-management";

/** Los 30 s por defecto no bastan cuando arrancan varios contenedores a la vez. */
const STARTUP_TIMEOUT_MS = 120_000;

/**
 * Arranca un RabbitMQ en Docker para los tests de un archivo, que debe pararlo al acabar.
 * La primera vez descarga la imagen, así que conviene dar un tiempo de espera amplio.
 */
export function startRabbitMq(): Promise<StartedRabbitMQContainer> {
  return new RabbitMQContainer(IMAGE).withStartupTimeout(STARTUP_TIMEOUT_MS).start();
}
