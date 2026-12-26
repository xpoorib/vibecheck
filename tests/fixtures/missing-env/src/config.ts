const databaseUrl = process.env.DATABASE_URL;
const apiKey = process.env.API_KEY;
const stripeSecret = process.env.NEXT_PUBLIC_STRIPE_SECRET_KEY;
const flag = import.meta.env.VITE_UNDOCUMENTED_FLAG;

export function configure(): Record<string, unknown> {
  return {
    databaseUrl: databaseUrl ?? 'sqlite::memory:',
    hasApiKey: Boolean(apiKey),
    stripeSecretLength: stripeSecret?.length ?? 0,
    flag: flag ?? 'off',
  };
}
