
#!/bin/bash

set -euo pipefail

GREEN='\033[0;32m'
RED='\033[0;31m'
NC='\033[0m'

# Resolve project directories
scriptDir="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
projectDir="$(cd -- "$scriptDir/.." && pwd)"

extensionName=re-notification-center
metadataFile=$projectDir/metadata.json
schemaFile=$projectDir/schemas/org.gnome.shell.extensions.re-notification-center.gschema.xml
localeDir=$projectDir/locale
potFile=$localeDir/$extensionName.pot

echo -n "Validando dependencias..."

for command in python3 xgettext msgmerge; do
    if ! command -v "$command" >/dev/null 2>&1; then
        echo -e "${RED}ERROR${NC}: $command es necesario."
        exit 1
    fi
done

echo -e "${GREEN}OK${NC}"

# Validate source files and directories
for file in "$metadataFile" "$schemaFile" \
            "$projectDir/extension.js" "$projectDir/prefs.js"; do
    if [[ ! -f "$file" ]]; then
        echo -e "${RED}ERROR${NC}: No se encuentra $file"
        exit 1
    fi
done

if [[ ! -d "$localeDir" ]]; then
    echo -e "${RED}ERROR${NC}: No se encuentra el directorio locale."
    exit 1
fi

# Locate translation catalogs before starting
shopt -s nullglob
poFiles=("$localeDir"/*/"$extensionName.po")
shopt -u nullglob

if (( ${#poFiles[@]} == 0 )); then
    echo -e "${RED}ERROR${NC}: No se encontraron catálogos PO."
    exit 1
fi

# Prepare temporary files
buildDir=$(mktemp -d)
normalizedPot=$(mktemp "$localeDir/.${extensionName}.pot.XXXXXX")

cleanup() {
    rm -rf "$buildDir"
    rm -f "$normalizedPot"
}
trap cleanup EXIT

metadataJs=$buildDir/rnc-metadata.js
schemaJs=$buildDir/rnc-schema.js
tempPot=$buildDir/$extensionName.pot

echo -n "Validando metadata y extrayendo cadenas..."

metadataInfo=$(python3 - "$metadataFile" "$schemaFile" "$metadataJs" "$schemaJs" <<'PY'
import json
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

metadata_file, schema_file, metadata_js, schema_js = sys.argv[1:]

try:
    metadata = json.loads(
        Path(metadata_file).read_text(encoding="utf-8")
    )

    if not isinstance(metadata, dict):
        raise ValueError("metadata.json debe contener un objeto JSON.")

    required_fields = ("name", "version-name", "description")

    for field in required_fields:
        value = metadata.get(field)

        if not isinstance(value, str) or not value.strip():
            raise ValueError(
                f"El campo '{field}' de metadata.json falta o está vacío."
            )

    schema = ET.parse(schema_file).getroot()

    metadata_strings = [
        metadata["name"],
        metadata["description"],
    ]

    schema_strings = []

    for element in schema.iter():
        if element.tag in ("summary", "description") and element.text:
            value = element.text.strip()

            if value:
                schema_strings.append(value)

    def write_js(path, strings):
        content = "\n".join(
            f"_({json.dumps(value, ensure_ascii=False)});"
            for value in strings
        )
        Path(path).write_text(content, encoding="utf-8")

    write_js(metadata_js, metadata_strings)
    write_js(schema_js, schema_strings)

    # Return package information to the shell script.
    print(metadata["name"])
    print(metadata["version-name"])

except (OSError, json.JSONDecodeError, ET.ParseError, ValueError) as error:
    print(f"ERROR: {error}", file=sys.stderr)
    sys.exit(1)

PY
)

packageName=${metadataInfo%%$'\n'*}
packageVersion=${metadataInfo#*$'\n'}

echo -e "${GREEN}OK${NC}"

# Generate POT
echo -n "Generando catálogo POT..."

(
    cd "$projectDir"

    xgettext \
        --language=JavaScript \
        --from-code=UTF-8 \
        --keyword=_ \
        --package-name="$packageName" \
        --package-version="$packageVersion" \
        --output="$tempPot" \
        extension.js \
        prefs.js \
        "$metadataJs" \
        "$schemaJs"
)

# Normalize temporary source references
python3 - "$tempPot" "$normalizedPot" <<'PY'
import re
import sys
from pathlib import Path

source = Path(sys.argv[1])
destination = Path(sys.argv[2])

content = source.read_text(encoding="utf-8")

content = re.sub(
    r"(?<!\S)\S*rnc-metadata\.js:\d+",
    "metadata.json",
    content,
)

content = re.sub(
    r"(?<!\S)\S*rnc-schema\.js:\d+",
    "schemas/org.gnome.shell.extensions.re-notification-center.gschema.xml",
    content,
)

# Remove duplicated source references while preserving their order.
normalized_lines = []

for line in content.splitlines():
    if line.startswith("#: "):
        references = line[3:].split()
        references = list(dict.fromkeys(references))
        line = "#: " + " ".join(references)

    normalized_lines.append(line)

destination.write_text(
    "\n".join(normalized_lines) + "\n",
    encoding="utf-8",
)
PY

# Replace POT only after successful generation and normalization
mv "$normalizedPot" "$potFile"

echo -e "${GREEN}OK${NC}"

# Update translation catalogs
echo "Actualizando catálogos PO..."

catalogCount=0

for poFile in "${poFiles[@]}"; do
    language=$(basename "$(dirname "$poFile")")
    echo -en "\t$language "

    msgmerge --update --backup=none "$poFile" "$potFile"

    catalogCount=$((catalogCount + 1))
done
echo -ne "Actualización completada... ${GREEN}OK${NC}"
echo
echo "Traducciones actualizadas: $catalogCount"
echo "POT: $potFile"
