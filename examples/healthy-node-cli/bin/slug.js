#!/usr/bin/env node
import { readFile } from 'node:fs/promises';
import { parseArgs } from '../src/args.js';
import { slugify } from '../src/slugify.js';

const options = parseArgs(process.argv.slice(2));

if (options.help) {
  process.stdout.write('Usage: slug [text]\n\nReads text from stdin when no argument is given.\n');
  process.exit(0);
}

const input = options.text ?? (await readFile(0, 'utf8'));
process.stdout.write(`${slugify(input)}\n`);
