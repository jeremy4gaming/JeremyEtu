#!/usr/bin/env dotnet
// Fails when the tests run too few lines of the server and of the islands:
//   dotnet run .github/scripts/coverage-floor.cs -- <folder of the Cobertura reports> <minimum, in %>
// What .NET generates (migrations, JSON, OpenAPI, validation, regular expressions) would only inflate the figure: it is left out.
#:property RestorePackagesWithLockFile=false
#:property RestoreLockedMode=false

using System.Globalization;
using System.Xml.Linq;

var (reports, minimum) = (args[0], double.Parse(args[1], CultureInfo.InvariantCulture));
string[] generated = ["Migrations", "SourceGeneration", "Generator", "/obj/"];

var lines = (
    from report in Directory.EnumerateFiles(reports, "*.cobertura.xml", SearchOption.AllDirectories)
    from type in XDocument.Load(report).Descendants("class")
    let file = ((string?)type.Attribute("filename") ?? "").Replace('\\', '/')
    where !generated.Any(part => file.Contains(part, StringComparison.Ordinal))
    from line in type.Descendants("line")
    // A line can be in several reports: one test is enough to cover it.
    group (int?)line.Attribute("hits") > 0 by (File: file, Number: (int?)line.Attribute("number")) into hits
    select (Folder: Path.GetFileName(Path.GetDirectoryName(hits.Key.File)), Covered: hits.Any(covered => covered))).ToList();

if (lines.Count == 0)
{
    Console.Error.WriteLine($"No coverage report in {reports}.");
    return 1;
}

foreach (var folder in lines.GroupBy(line => line.Folder, StringComparer.Ordinal).OrderByDescending(folder => folder.Count()).Take(12))
{
    Console.WriteLine($"{Rate(folder),6:F1} %  {folder.Count(),5} lines  {folder.Key}");
}

var rate = Rate(lines);
Console.WriteLine($"{rate,6:F1} %  {lines.Count,5} lines  in all, for a minimum of {minimum} %");
return rate < minimum ? 1 : 0;

static double Rate(IEnumerable<(string? Folder, bool Covered)> lines) => 100 * lines.Average(line => line.Covered ? 1 : 0);
