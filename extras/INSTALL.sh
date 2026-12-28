#!/bin/bash

set -e

# Extension information
uuid="re-notification-center@mguel-cr"
gettextDomain="re-notification-center"
schemaFile="org.gnome.shell.extensions.re-notification-center.gschema.xml"

# Resolve extension repository
scriptDir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"

if [ -f "$scriptDir/metadata.json" ]; then
    rootDir="$scriptDir"
elif [ -f "$scriptDir/../metadata.json" ]; then
    rootDir="$(cd -- "$scriptDir/.." && pwd)"
elif [ -f "$scriptDir/$uuid/metadata.json" ]; then
    rootDir="$scriptDir"
else
    echo "Error: Could not locate repository root."
    exit 1
fi

# Resolve extension source directory
if [ -f "$rootDir/extension.js" ]; then
    sourceDir="$rootDir"
elif [ -f "$rootDir/$uuid/extension.js" ]; then
    sourceDir="$rootDir/$uuid"
else
    echo "Error: Could not locate extension source directory."
    exit 1
fi

# Temporary directory
tmpDir="$(mktemp -d)"
trap 'rm -rf "$tmpDir"' EXIT

# Prepare translation files
poDir="$tmpDir/po"
mkdir -p "$poDir"

translationCount=0

for poFile in "$rootDir"/locale/*/"$gettextDomain.po"; do
    [ -f "$poFile" ] || continue

    language="$(basename "$(dirname "$poFile")")"
    cp "$poFile" "$poDir/$language.po"
    ((translationCount += 1))
done

if [ "$translationCount" -eq 0 ]; then
    echo "Warning: No translation files found."
    exit 1
fi

# Build pack arguments
packArgs=(
    "--podir=$poDir"
    "--gettext-domain=$gettextDomain"
    "--out-dir=$tmpDir"
    "--force"
)

# Include auxiliary source files when available
for file in prefsGtk3.js prefsGtk4.js prefsUtils.js extensionConstants.js; do
    if [ -f "$sourceDir/$file" ]; then
        packArgs+=("--extra-source=$sourceDir/$file")
    fi
done

# Include required extension resources
for file in LICENSE eicon.png; do
    if [ -f "$sourceDir/$file" ]; then
        packArgs+=("--extra-source=$sourceDir/$file")
    else
        echo "Error: Required file not found: $file"
        exit 1
    fi
done

# Include extension schema
if [ -f "$sourceDir/schemas/$schemaFile" ]; then
    :
elif [ -f "$rootDir/schemas/$schemaFile" ]; then
    packArgs+=("--schema=$rootDir/schemas/$schemaFile")
else
    echo "Error: Required schema not found: $schemaFile"
    exit 1
fi

# Pack and install extension
echo "Packing $uuid..."
gnome-extensions pack "${packArgs[@]}" "$sourceDir"

echo "Installing $uuid..."
gnome-extensions install "$tmpDir/$uuid.shell-extension.zip" --force

echo "Installation completed."
