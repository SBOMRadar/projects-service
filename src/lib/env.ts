/**
 * Lectura centralizada de variables de entorno.
 * Ningún secreto va en el código: solo se leen de process.env.
 */
export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}
