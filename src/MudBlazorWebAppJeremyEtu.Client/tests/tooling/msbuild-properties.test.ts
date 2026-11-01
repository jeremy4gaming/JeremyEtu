import test from 'node:test';
import assert from 'node:assert/strict';
import { readProperties, resolveProperty } from '../../tools/msbuild-properties.ts';

const packages = `
<Project>
  <PropertyGroup>
    <AspNetCoreVersion>10.0.14</AspNetCoreVersion>
    <EntityFrameworkCoreVersion>10.0.14</EntityFrameworkCoreVersion>
    <NestedVersion>$(AspNetCoreVersion)</NestedVersion>
    <SpacedVersion>  1.2.3  </SpacedVersion>
  </PropertyGroup>
  <ItemGroup>
    <PackageVersion Include="Microsoft.EntityFrameworkCore.Sqlite" Version="$(EntityFrameworkCoreVersion)" />
  </ItemGroup>
</Project>`;

void test('readProperties lit les propriétés simples et ignore les éléments avec attributs', () => {
    const properties = readProperties(packages);
    assert.equal(properties.get('aspnetcoreversion'), '10.0.14');
    assert.equal(properties.get('entityframeworkcoreversion'), '10.0.14');
    assert.equal(properties.size, 4);
});

void test('resolveProperty remplace les références, y compris imbriquées', () => {
    const properties = readProperties(packages);
    assert.equal(resolveProperty('$(EntityFrameworkCoreVersion)', properties), '10.0.14');
    assert.equal(resolveProperty('$(NestedVersion)', properties), '10.0.14');
    assert.equal(resolveProperty('10.0.14', properties), '10.0.14');
});

void test('resolveProperty respecte la casse MSBuild et les espaces', () => {
    const properties = readProperties(packages);
    assert.equal(resolveProperty('$(entityframeworkcoreversion)', properties), '10.0.14');
    assert.equal(resolveProperty('  $(EntityFrameworkCoreVersion)  ', properties), '10.0.14');
    assert.equal(properties.get('spacedversion'), '1.2.3');
});

void test('resolveProperty laisse intactes les références inconnues et les cycles', () => {
    const properties = new Map([
        ['a', '$(b)'],
        ['b', '$(a)'],
    ]);
    assert.equal(resolveProperty('$(Inconnue)', properties), '$(Inconnue)');
    assert.match(resolveProperty('$(A)', properties), /\$\((?:a|b)\)/i);
});
