import pytest
from app.bundle.schema import ModelSpec
from app.bundle.validator import _VALID_LAYERS
from app.bundle.model_edit import _VALID_LAYERS as EDIT_VALID_LAYERS

def test_model_spec_layer_coercion():
    assert ModelSpec(layer="staging").layer == "staging"
    assert ModelSpec(layer="dwh").layer == "dwh"
    assert ModelSpec(layer="mart").layer == "mart"
    # Legacy coercion
    assert ModelSpec(layer="dimensions").layer == "dwh"
    assert ModelSpec(layer="facts").layer == "dwh"
    assert ModelSpec(layer="marts").layer == "mart"
    assert ModelSpec(layer="intermediate").layer == "dwh"

def test_valid_layers_constant():
    assert _VALID_LAYERS == {"staging", "dwh", "mart"}
    assert EDIT_VALID_LAYERS == {"staging", "dwh", "mart"}
