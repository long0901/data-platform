"""YAML serialization utility supporting clean multiline block scalar formatting."""

from __future__ import annotations

from typing import Any

import yaml


class BlockStyleDumper(yaml.SafeDumper):
    """Custom PyYAML Dumper that outputs multiline strings as block scalars (|)."""

    pass


def _str_representer(dumper: yaml.SafeDumper, data: str):
    # If the string contains newlines, represent it as a block scalar (|)
    if "\n" in data:
        # Strip trailing carriage returns if any
        clean_data = data.replace("\r\n", "\n")
        return dumper.represent_scalar("tag:yaml.org,2002:str", clean_data, style="|")
    return dumper.represent_scalar("tag:yaml.org,2002:str", data)


BlockStyleDumper.add_representer(str, _str_representer)


def safe_dump_yaml(data: Any, sort_keys: bool = False, **kwargs) -> str:
    """Dumps Python data structures into clean YAML with block scalar multiline strings."""
    return yaml.dump(data, Dumper=BlockStyleDumper, sort_keys=sort_keys, allow_unicode=True, **kwargs)
