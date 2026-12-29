#!/bin/sh
# Differential fuzz: Python writes cases with its answers, Node must agree.
# Usage: scripts/fuzz.sh [cases] [seed]
set -e
cd "$(dirname "$0")/.."
out=$(mktemp -d)
trap 'rm -rf "$out"' EXIT
PYTHONPATH=src "${PYTHON:-python3}" scripts/fuzz_generate.py --cases "${1:-6000}" --seed "${2:-1}" > "$out/cases.jsonl"
node scripts/fuzz_compare.js "$out/cases.jsonl"
