import { RabbitMQContainer, type StartedRabbitMQContainer } from "@testcontainers/rabbitmq";

/** La misma imagen que `docker-compose.yml`: los reintentos retardados exigen la 4.3 o superior. */
const IMAGE = "rabbitmq:4.3-management";

/**
 * Arranca un RabbitMQ en Docker para los tests de un archivo, que debe pararlo al acabar.
 * La primera vez descarga la imagen, así que conviene dar un tiempo de espera amplio.
 */
export function startRabbitMq(): Promise<StartedRabbitMQContainer> {
  return new RabbitMQContainer(IMAGE).start();
}
