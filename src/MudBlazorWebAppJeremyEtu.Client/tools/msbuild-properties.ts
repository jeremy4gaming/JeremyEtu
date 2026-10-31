// Minimal MSBuild property reader for the version check.
// Directory.Packages.props centralizes versions through properties such as
// $(EntityFrameworkCoreVersion); the update check must compare the resolved
// value, not the literal expression.

export function readProperties(xml: string): Map<string, string> {
    const properties = new Map<string, string>();
    // Only simple elements: <Name>value</Name>. Elements with attributes are
    // package declarations and are intentionally ignored.
    for (const match of xml.matchAll(/<([A-Za-z_][\w.-]*)>([^<]*)<\/\1>/g)) {
        properties.set(match[1].toLowerCase(), match[2].trim());
    }
    return properties;
}

export function resolveProperty(value: string, properties: Map<string, string>, depth = 0): string {
    const trimmed = value.trim();
    if (depth >= 8) {
        return trimmed;
    }
    // MSBuild property names are case-insensitive.
    return trimmed.replace(/\$\(([^)]+)\)/g, (reference, name: string) => {
        const property = properties.get(name.trim().toLowerCase());
        return property === undefined ? reference : resolveProperty(property, properties, depth + 1);
    });
}
