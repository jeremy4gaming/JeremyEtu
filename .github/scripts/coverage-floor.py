#!/usr/bin/env python3
"""Couverture de lignes du code applicatif, à partir des rapports Cobertura.

Les migrations EF et le code produit par les générateurs de sources (System.Text.Json,
OpenAPI, validation, regex) sont exclus : ils gonflent le pourcentage global sans rien dire
de la qualité des tests. Usage : coverage-floor.py <dossier-des-rapports> <plancher-en-%>
"""
import glob
import sys
import xml.etree.ElementTree as ET
from collections import defaultdict

GENERATED = ('Migrations', 'SourceGeneration', 'Generator', '/obj/')


def is_application(filename: str) -> bool:
    normalized = filename.replace('\\', '/')
    return not any(marker in normalized for marker in GENERATED)


def main(results_dir: str, floor: float) -> int:
    reports = glob.glob(f'{results_dir}/**/*.cobertura.xml', recursive=True)
    if not reports:
        print(f'Aucun rapport Cobertura dans {results_dir}.')
        return 1

    # Une même ligne peut apparaître dans plusieurs rapports : on garde le meilleur résultat.
    lines: dict[tuple[str, str], int] = {}
    for report in reports:
        for cls in ET.parse(report).getroot().iter('class'):
            filename = cls.get('filename', '')
            if not is_application(filename):
                continue
            for line in cls.iter('line'):
                key = (filename, line.get('number', ''))
                hits = int(line.get('hits', '0'))
                lines[key] = max(lines.get(key, 0), hits)

    total = len(lines)
    covered = sum(1 for hits in lines.values() if hits > 0)
    rate = 100 * covered / total if total else 0.0

    areas: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    for (filename, _), hits in lines.items():
        parts = filename.replace('\\', '/').split('/')
        area = parts[-2] if len(parts) > 1 else filename
        areas[area][1] += 1
        areas[area][0] += hits > 0

    print(f'Couverture du code applicatif : {rate:.1f} % ({covered}/{total} lignes)')
    for area, (hit, count) in sorted(areas.items(), key=lambda item: -item[1][1])[:12]:
        print(f'  {100 * hit / count:5.1f} %  {count:5d} lignes  {area}')

    if rate < floor:
        print(f'La couverture applicative est sous le plancher de {floor:.0f} %.')
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1], float(sys.argv[2])))
