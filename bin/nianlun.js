#!/usr/bin/env node
import('../src/cli/main.js').then((m) => m.main(process.argv.slice(2)));
