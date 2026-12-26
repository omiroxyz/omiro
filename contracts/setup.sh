#!/usr/bin/env bash
# Fetches the Solidity dependencies into contracts/lib (not committed), each pinned to an exact commit.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p lib
fetch() { # repo commit destination
  if [ ! -d "$3" ] || [ -z "$(ls -A "$3" 2>/dev/null)" ]; then
    rm -rf "$3"; mkdir -p "$(dirname "$3")"
    local tmp; tmp=$(mktemp -d)
    curl -sfL "https://github.com/$1/archive/$2.tar.gz" | tar xz -C "$tmp"
    mv "$tmp"/* "$3"; rm -rf "$tmp"
  fi
}
fetch foundry-rs/forge-std 1eea5bae12ae557d589f9f0f0edae2faa47cb262 lib/forge-std
fetch OpenZeppelin/openzeppelin-contracts acd4ff74de833399287ed6b31b4debf6b2b35527 lib/openzeppelin-contracts
echo "contracts/lib ready"
