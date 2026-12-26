/**
 * Parse CLI arguments without a dependency.
 * @param {string[]} argv arguments after the script name
 * @returns {{ text?: string, help: boolean }}
 */
export function parseArgs(argv) {
  const help = argv.includes('--help') || argv.includes('-h');
  const text = argv.find((value) => !value.startsWith('-'));
  return { text, help };
}
