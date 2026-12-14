from app.ai.playbooks import PlaybookResolver, LOCAL_PLAYBOOK_REGISTRY
from app.ai.intent_router import IntentRouter

def test_explain_inherited_base_roles_registered():
    access_scenarios = LOCAL_PLAYBOOK_REGISTRY.get("access", [])
    scenario_ids = [s.scenario_id for s in access_scenarios]
    assert "explain_inherited_base_roles" in scenario_ids

    # Find the scenario
    scenario = next(s for s in access_scenarios if s.scenario_id == "explain_inherited_base_roles")
    assert "bi_user" in scenario.deep_explanation
    assert "dlt_user" in scenario.deep_explanation
    assert "dbt_user" in scenario.deep_explanation
    assert "#select-base-role" in str(scenario.step_by_step)

def test_intent_matching_inherited_base_role():
    # English query
    scenario_en = PlaybookResolver.match_scenario("access", "What is the inherited base role and which one should I pick?")
    assert scenario_en is not None
    assert scenario_en.scenario_id in ["explain_inherited_base_roles", "provision_bi_user"]

    # Vietnamese query
    scenario_vn = PlaybookResolver.match_scenario("access", "Inherited Base Role là gì và tôi nên chọn role nào cho analyst?")
    assert scenario_vn is not None
    assert scenario_vn.scenario_id == "explain_inherited_base_roles"

    # Intent Router heuristic test
    res = IntentRouter.classify_and_rewrite(
        question="Inherited Base Role là gì?",
        domain="access",
        history=[],
        provider=None,
    )
    assert res.matched_scenario_id in ["explain_inherited_base_roles", "provision_bi_user"]
