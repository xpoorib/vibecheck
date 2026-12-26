import { greet } from './greet.js';

const apiUrl: string = process.env.API_URL ?? 'http://localhost:3000';
console.log(greet('world'), apiUrl);
