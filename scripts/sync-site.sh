#!/bin/sh
# Copy the checker into the playground, which is served from site/ alone.
set -e
cd "$(dirname "$0")/.."
cp js/receipts.js site/receipts.js
echo "site/receipts.js is up to date"
