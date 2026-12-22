using System.Text.Json;
using System.Text.Json.Serialization;

namespace MudBlazorWebAppJeremyEtu.Client.Interop;

/// <summary>Reads and writes an enum with the camel-case names used by the TypeScript code.</summary>
internal sealed class WireEnumConverter<TEnum>() : JsonStringEnumConverter<TEnum>(JsonNamingPolicy.CamelCase, allowIntegerValues: false)
    where TEnum : struct, Enum;

internal static class WireEnum
{
    extension<TEnum>(TEnum value)
        where TEnum : struct, Enum
    {
        /// <summary>The name shared with the scripts and the stylesheet (<c>data-*</c> attributes, ids).</summary>
        public string Wire => JsonNamingPolicy.CamelCase.ConvertName(value.ToString());
    }
}
