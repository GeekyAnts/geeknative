import Foundation

/// Host plugin for `geeknative_localization`. One `invoke` entry, same JSON envelope as a native module.
public enum LocalizationPlugin: Sendable {
    public static func invoke(method: String, payloadJson: String) async -> String {
        switch method {
        case "get_locales":
            return envelope(ok: LocalizationHost.locales())
        case "get_calendars":
            return envelope(ok: LocalizationHost.calendars())
        default:
            return envelope(error: "method_not_found", message: "Unknown localization method '\(method)'")
        }
    }
}

private enum LocalizationHost {
    static func locales() -> [[String: Any]] {
        let settings = Locale.current
        let tags = Locale.preferredLanguages.isEmpty ? [settings.identifier] : Locale.preferredLanguages
        let temperature = temperatureUnit()
        return tags.map { tag in
            let languageLocale = Locale(identifier: tag)
            return [
                "language_tag": tag,
                "language_code": jsonString(languageLocale.language.languageCode?.identifier),
                "language_script_code": jsonString(languageLocale.language.script?.identifier),
                "language_region_code": jsonString(languageLocale.region?.identifier),
                "region_code": jsonString(settings.region?.identifier),
                "text_direction": languageLocale.language.characterDirection == .rightToLeft ? "rtl" : "ltr",
                "decimal_separator": jsonString(settings.decimalSeparator),
                "digit_grouping_separator": jsonString(settings.groupingSeparator),
                "measurement_system": measurementSystem(settings),
                "currency_code": jsonString(settings.currency?.identifier),
                "currency_symbol": jsonString(settings.currencySymbol),
                "language_currency_code": jsonString(languageLocale.currency?.identifier),
                "language_currency_symbol": jsonString(languageLocale.currencySymbol),
                "temperature_unit": jsonString(temperature),
            ]
        }
    }

    static func calendars() -> [[String: Any]] {
        let calendar = Locale.current.calendar
        return [[
            "calendar": unicodeCalendarIdentifier(calendar),
            "time_zone": calendar.timeZone.identifier,
            "uses_24hour_clock": uses24HourClock(),
            "first_weekday": calendar.firstWeekday,
        ]]
    }

    static func measurementSystem(_ locale: Locale) -> String {
        switch locale.measurementSystem {
        case .us: return "us"
        case .uk: return "uk"
        case .metric: return "metric"
        default: return "metric"
        }
    }

    static func temperatureUnit() -> String? {
        let formatter = MeasurementFormatter()
        formatter.locale = Locale.current
        let formatted = formatter.string(from: Measurement(value: 0, unit: UnitTemperature.celsius))
        guard let unit = formatted.last else { return nil }
        return unit == "F" ? "fahrenheit" : "celsius"
    }

    static func uses24HourClock() -> Bool {
        guard let format = DateFormatter.dateFormat(fromTemplate: "j", options: 0, locale: Locale.current) else {
            return true
        }
        return format.firstIndex(of: "a") == nil
    }

    /// Maps Foundation calendar identifiers to Unicode calendar types. `gregorian` is `gregory`.
    static func unicodeCalendarIdentifier(_ calendar: Calendar) -> String {
        switch calendar.identifier {
        case .buddhist: return "buddhist"
        case .chinese: return "chinese"
        case .coptic: return "coptic"
        case .ethiopicAmeteAlem: return "ethioaa"
        case .ethiopicAmeteMihret: return "ethiopic"
        case .gregorian: return "gregory"
        case .hebrew: return "hebrew"
        case .indian: return "indian"
        case .islamic: return "islamic"
        case .islamicCivil: return "islamic-civil"
        case .islamicTabular: return "islamic-tbla"
        case .islamicUmmAlQura: return "islamic-umalqura"
        case .iso8601: return "iso8601"
        case .japanese: return "japanese"
        case .persian: return "persian"
        case .republicOfChina: return "roc"
        default:
            let name = String(describing: calendar.identifier)
            return name == "gregorian" ? "gregory" : name
        }
    }
}

private func jsonString(_ value: String?) -> Any {
    value ?? NSNull()
}

private func envelope(ok value: Any) -> String {
    encode(["ok": true, "data": value]) ?? #"{"ok":false,"code":"internal","message":"Could not encode localization"}"#
}

private func envelope(error code: String, message: String) -> String {
    encode(["ok": false, "code": code, "message": message])
        ?? #"{"ok":false,"code":"internal","message":"Could not encode localization error"}"#
}

private func encode(_ body: [String: Any]) -> String? {
    guard JSONSerialization.isValidJSONObject(body),
          let data = try? JSONSerialization.data(withJSONObject: body) else { return nil }
    return String(data: data, encoding: .utf8)
}
