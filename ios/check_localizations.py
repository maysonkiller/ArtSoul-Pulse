"""Check source tables for missing translations without requiring an Apple SDK."""
from pathlib import Path
import json
import re

IOS = Path(__file__).resolve().parent
PULSE = IOS / "Pulse"


def read_table(language, name):
    file = PULSE / (language + ".lproj") / (name + ".strings")
    strings = {}
    for number, line in enumerate(file.read_text(encoding="utf-8").splitlines(), 1):
        if not line.strip():
            continue
        key, value = (json.loads(x) for x in line.removesuffix(";").split(" = ", 1))
        if not line.endswith(";") or key in strings or not value.strip():
            raise ValueError(f"{file.name}, line {number}")
        strings[key] = value
    return strings


def check_tables(name, keys):
    tables = [read_table(lang, name) for lang in ("en", "ru")]
    for lang, table in zip(("en", "ru"), tables):
        if table.keys() != keys:
            raise ValueError(f"{lang}/{name} missing or extra keys {sorted(set(table) ^ keys)}")
    if any(tables[0][key] == tables[1][key] for key in keys):
        raise ValueError(f"{name} has identical translations")
    print(f"{name} EN/RU OK ({len(keys)} keys)")
    return tables


def main():
    source = "\n".join(p.read_text(encoding="utf-8") for p in PULSE.glob("*.swift"))
    intent = (PULSE / "ReviewIntent.swift").read_text(encoding="utf-8")
    keys = set(re.findall(r'String\(localized: "([^"]+)"', source))
    keys.update(re.findall(r'LocalizedStringResource\("([^"]+)"', source))
    keys.update(re.findall(
        r'(?:LocalizedStringResource = |IntentDescription\(|title: |shortTitle: |requestValueDialog: |dialog: |Dialog: )"([^"]+)"',
        intent))
    check_tables("Localizable", keys)

    phrases = {key.replace(r"\(.applicationName)", "${applicationName}")
               for key in re.findall(r'"([^"]*?\.applicationName\)[^"]*?)"', intent)}
    if not phrases:
        raise ValueError("No Siri phrases found")
    for table in check_tables("AppShortcuts", phrases):
        if any(phrase.count("${applicationName}") != 1 for phrase in table.values()):
            raise ValueError("Each Siri phrase needs exactly one applicationName")

    settings = (IOS / "project.yml").read_text(encoding="utf-8")
    privacy = dict(re.findall(r"^ +([A-Za-z]+UsageDescription): (.+)$", settings, re.M))
    english, _ = check_tables("InfoPlist", set(privacy))
    if english != privacy:
        raise ValueError("English descriptions must match the fallback in project.yml")


if __name__ == "__main__":
    main()
