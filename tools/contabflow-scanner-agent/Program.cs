using System.Runtime.InteropServices;
using System.Text.Json;

const string Version = "0.1.0";
const string DefaultUrl = "http://127.0.0.1:4567";

var builder = WebApplication.CreateBuilder(args);
var localSettings = LocalAgentSettings.Load(AppContext.BaseDirectory);
var listenUrl = Environment.GetEnvironmentVariable("CONTABFLOW_SCANNER_URL")
                ?? localSettings.ListenUrl
                ?? DefaultUrl;
var allowedOrigins = (Environment.GetEnvironmentVariable("CONTABFLOW_ALLOWED_ORIGINS")
                      ?? localSettings.AllowedOrigins
                      ?? "http://localhost:3000,http://127.0.0.1:3000")
  .Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

builder.WebHost.UseUrls(listenUrl);
builder.Services.AddCors(options =>
{
  options.AddPolicy("contabflow", policy =>
  {
    policy.WithOrigins(allowedOrigins)
      .AllowAnyHeader()
      .AllowAnyMethod();
  });
});

var app = builder.Build();
app.UseCors("contabflow");

app.MapGet("/health", () =>
{
  var wiaAvailable = WiaScanner.IsAvailable();
  return Results.Json(new HealthResponse(
    Ok: true,
    Version: Version,
    Platform: RuntimeInformation.OSDescription,
    ScannerProvider: "wia",
    WiaAvailable: wiaAvailable,
    ListenUrl: listenUrl
  ));
});

app.MapGet("/devices", () =>
{
  var result = WiaScanner.ListDevices();
  return result.Error is null
    ? Results.Json(new DevicesResponse(result.Devices))
    : Results.Json(new DevicesResponse(result.Devices, result.Error), statusCode: StatusCodes.Status503ServiceUnavailable);
});

app.MapPost("/scan", async (ScanRequest request) =>
{
  await Task.CompletedTask;

  var result = WiaScanner.Scan(request);
  if (result.Error is not null)
  {
    return Results.Json(new ScanErrorResponse(result.Error), statusCode: result.StatusCode);
  }

  var fileName = $"contabflow-scan-{DateTimeOffset.UtcNow:yyyyMMdd-HHmmss}.{result.Extension}";
  return Results.File(result.Bytes!, result.ContentType, fileName);
});

app.Run();

public sealed record HealthResponse(
  bool Ok,
  string Version,
  string Platform,
  string ScannerProvider,
  bool WiaAvailable,
  string ListenUrl
);

public sealed record DevicesResponse(IReadOnlyList<ScannerDevice> Devices, string? Error = null);

public sealed record ScannerDevice(string Id, string Name, string Kind, bool IsDefault);

public sealed record ScanRequest(
  string? DeviceId,
  string? DocumentType,
  string? Format,
  string? ColorMode,
  int? ResolutionDpi
);

public sealed record ScanErrorResponse(string Error);

internal sealed record DeviceListResult(IReadOnlyList<ScannerDevice> Devices, string? Error = null);

internal sealed record ScanResult(
  byte[]? Bytes,
  string ContentType,
  string Extension,
  string? Error = null,
  int StatusCode = StatusCodes.Status200OK
);

internal sealed record LocalAgentSettings(string? ListenUrl, string? AllowedOrigins)
{
  public static LocalAgentSettings Load(string baseDirectory)
  {
    var path = Path.Combine(baseDirectory, "scanner-agent.settings.json");
    if (!File.Exists(path))
    {
      return new LocalAgentSettings(null, null);
    }

    try
    {
      var settings = JsonSerializer.Deserialize<LocalAgentSettings>(
        File.ReadAllText(path),
        new JsonSerializerOptions { PropertyNameCaseInsensitive = true }
      );
      return settings ?? new LocalAgentSettings(null, null);
    }
    catch
    {
      return new LocalAgentSettings(null, null);
    }
  }
}

internal static class WiaScanner
{
  private const string PngFormat = "{B96B3CAF-0728-11D3-9D7B-0000F81EF32E}";
  private const string JpegFormat = "{B96B3CAE-0728-11D3-9D7B-0000F81EF32E}";
  private const string TiffFormat = "{B96B3CB1-0728-11D3-9D7B-0000F81EF32E}";

  public static bool IsAvailable()
  {
    if (!OperatingSystem.IsWindows())
    {
      return false;
    }

    return Type.GetTypeFromProgID("WIA.DeviceManager") is not null;
  }

  public static DeviceListResult ListDevices()
  {
    if (!OperatingSystem.IsWindows())
    {
      return new DeviceListResult(Array.Empty<ScannerDevice>(), "El agente WIA solo esta disponible en Windows.");
    }

    try
    {
      var manager = CreateWiaDeviceManager();
      var devices = new List<ScannerDevice>();
      var index = 0;

      foreach (var deviceInfo in manager.DeviceInfos)
      {
        index++;
        if (!IsScanner(deviceInfo))
        {
          continue;
        }

        var id = ReadDynamicString(deviceInfo, "DeviceID")
                 ?? ReadWiaProperty(deviceInfo.Properties, "Unique Device ID")
                 ?? $"wia:{index}";
        var name = ReadWiaProperty(deviceInfo.Properties, "Name")
                   ?? ReadWiaProperty(deviceInfo.Properties, "Manufacturer")
                   ?? $"Scanner WIA {index}";

        devices.Add(new ScannerDevice(id, name, "wia", devices.Count == 0));
      }

      return new DeviceListResult(devices);
    }
    catch (COMException ex)
    {
      return new DeviceListResult(Array.Empty<ScannerDevice>(), $"No se pudo consultar WIA: {ex.Message}");
    }
    catch (Exception ex)
    {
      return new DeviceListResult(Array.Empty<ScannerDevice>(), $"No se pudo listar scanners: {ex.Message}");
    }
  }

  public static ScanResult Scan(ScanRequest request)
  {
    if (!OperatingSystem.IsWindows())
    {
      return new ScanResult(null, "application/json", "json", "El escaneo WIA solo esta disponible en Windows.", StatusCodes.Status503ServiceUnavailable);
    }

    try
    {
      var manager = CreateWiaDeviceManager();
      dynamic? selectedDeviceInfo = null;

      foreach (var deviceInfo in manager.DeviceInfos)
      {
        if (!IsScanner(deviceInfo))
        {
          continue;
        }

        var id = ReadDynamicString(deviceInfo, "DeviceID")
                 ?? ReadWiaProperty(deviceInfo.Properties, "Unique Device ID");
        if (string.IsNullOrWhiteSpace(request.DeviceId) || string.Equals(id, request.DeviceId, StringComparison.OrdinalIgnoreCase))
        {
          selectedDeviceInfo = deviceInfo;
          break;
        }
      }

      if (selectedDeviceInfo is null)
      {
        return new ScanResult(null, "application/json", "json", "No se encontro un scanner WIA disponible.", StatusCodes.Status404NotFound);
      }

      dynamic device = selectedDeviceInfo.Connect();
      dynamic item = device.Items[1];
      ConfigureScannerItem(item, request);

      var (wiaFormat, contentType, extension) = ResolveFormat(request.Format);
      dynamic image = item.Transfer(wiaFormat);
      if (contentType == "image/jpeg")
      {
        image = ReEncodeJpegWithWia(image, quality: 60);
      }
      byte[] bytes = image.FileData.BinaryData;

      return new ScanResult(bytes, contentType, extension);
    }
    catch (COMException ex)
    {
      return new ScanResult(null, "application/json", "json", $"WIA rechazo el escaneo: {ex.Message}", StatusCodes.Status502BadGateway);
    }
    catch (Exception ex)
    {
      return new ScanResult(null, "application/json", "json", $"No se pudo escanear el documento: {ex.Message}", StatusCodes.Status500InternalServerError);
    }
  }

  private static dynamic CreateWiaDeviceManager()
  {
    var managerType = Type.GetTypeFromProgID("WIA.DeviceManager")
      ?? throw new InvalidOperationException("WIA.DeviceManager no esta registrado en Windows.");
    return Activator.CreateInstance(managerType)
      ?? throw new InvalidOperationException("No se pudo crear WIA.DeviceManager.");
  }

  private static bool IsScanner(dynamic deviceInfo)
  {
    try
    {
      return Convert.ToInt32(deviceInfo.Type) == 1;
    }
    catch
    {
      return false;
    }
  }

  private static void ConfigureScannerItem(dynamic item, ScanRequest request)
  {
    var dpi = Math.Clamp(request.ResolutionDpi ?? 300, 75, 600);
    SetWiaProperty(item.Properties, 6147, dpi);
    SetWiaProperty(item.Properties, 6148, dpi);

    var colorMode = (request.ColorMode ?? "color").Trim().ToLowerInvariant();
    var intent = colorMode switch
    {
      "grayscale" or "gray" or "gris" => 2,
      "blackwhite" or "black-white" or "bw" or "blanco-negro" => 4,
      _ => 1,
    };
    SetWiaProperty(item.Properties, 6146, intent);
  }

  private static (string WiaFormat, string ContentType, string Extension) ResolveFormat(string? format)
  {
    return (format ?? "png").Trim().ToLowerInvariant() switch
    {
      "jpg" or "jpeg" => (JpegFormat, "image/jpeg", "jpg"),
      "tif" or "tiff" => (TiffFormat, "image/tiff", "tiff"),
      _ => (PngFormat, "image/png", "png"),
    };
  }

  private static string? ReadDynamicString(dynamic target, string property)
  {
    try
    {
      var value = target.GetType().InvokeMember(property, System.Reflection.BindingFlags.GetProperty, null, target, null);
      return value?.ToString();
    }
    catch
    {
      return null;
    }
  }

  private static string? ReadWiaProperty(dynamic properties, string name)
  {
    try
    {
      return properties[name].Value?.ToString();
    }
    catch
    {
      foreach (var property in properties)
      {
        try
        {
          if (string.Equals(property.Name?.ToString(), name, StringComparison.OrdinalIgnoreCase))
          {
            return property.Value?.ToString();
          }
        }
        catch
        {
          // Ignore malformed WIA properties.
        }
      }
    }

    return null;
  }

  private static void SetWiaProperty(dynamic properties, int propertyId, object value)
  {
    try
    {
      properties[propertyId].Value = value;
    }
    catch
    {
      // Some drivers expose read-only or incomplete WIA properties. The scan can continue with driver defaults.
    }
  }

  private static dynamic ReEncodeJpegWithWia(dynamic image, int quality)
  {
    try
    {
      var processType = Type.GetTypeFromProgID("WIA.ImageProcess");
      if (processType is null)
      {
        return image;
      }

      dynamic process = Activator.CreateInstance(processType)!;
      process.Filters.Add(process.FilterInfos["Convert"].FilterID);
      dynamic filter = process.Filters[1];
      SetWiaNamedProperty(filter.Properties, "FormatID", JpegFormat);
      SetWiaNamedProperty(filter.Properties, "Quality", Math.Clamp(quality, 35, 85));
      return process.Apply(image);
    }
    catch
    {
      return image;
    }
  }

  private static void SetWiaNamedProperty(dynamic properties, string name, object value)
  {
    try
    {
      properties[name].Value = value;
      return;
    }
    catch
    {
      foreach (var property in properties)
      {
        try
        {
          if (string.Equals(property.Name?.ToString(), name, StringComparison.OrdinalIgnoreCase))
          {
            property.Value = value;
            return;
          }
        }
        catch
        {
          // Ignore malformed WIA properties.
        }
      }
    }
  }
}
