// Deliberately insecure fixture. Every credential below is fake.
export const awsAccessKeyId = 'AKIAABCDEFGHIJKLMNOP';
export const githubToken = 'ghp_A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8';
export const apiKey = 'k9Fj2LmQ8xZr4TvB7yNc1WsD';
export const privateKey = `-----BEGIN RSA PRIVATE KEY-----
MIIEowIBAAKCAQEA0000000000000000000000000000000000000000
-----END RSA PRIVATE KEY-----`;

export function run(userInput) {
  eval(userInput);
  const code = new Function('return 1');
  const element = { innerHTML: '' };
  element.innerHTML = `<b>${userInput}</b>`;
  return code();
}

export const agent = { rejectUnauthorized: false };
export const endpoint = 'http://insecure.example.com/api';
export const corsOptions = { origin: true };
export const hash = (value) => value;
