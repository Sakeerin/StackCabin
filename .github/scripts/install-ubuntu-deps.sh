#!/usr/bin/env bash
set -euo pipefail

# The hosted images also configure third-party repositories. These jobs need
# Ubuntu packages and, for installer verification, the downloaded local deb.
sources=/etc/apt/sources.list.d/ubuntu.sources
if [[ ! -s "$sources" ]]; then
  sources=/etc/apt/sources.list
fi
if [[ ! -s "$sources" ]]; then
  echo "Ubuntu APT sources are missing from this runner" >&2
  exit 1
fi

apt_options=(-o "Dir::Etc::sourcelist=$sources" -o "Dir::Etc::sourceparts=-")
sudo apt-get "${apt_options[@]}" -o APT::Get::List-Cleanup=false update
sudo apt-get "${apt_options[@]}" install -y "$@"
