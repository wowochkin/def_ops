use agents_kshvi::{evaluate_choices, modern_fixture, ModernAgentProfile};

fn cautious_profile() -> ModernAgentProfile {
    serde_json::from_str(include_str!(
        "../../../packages/kshvi-agents/data/modern-profiles/command-cautious.json"
    ))
    .expect("осторожный профиль читается")
}

fn bold_profile() -> ModernAgentProfile {
    serde_json::from_str(include_str!(
        "../../../packages/kshvi-agents/data/modern-profiles/command-bold.json"
    ))
    .expect("дерзкий профиль читается")
}

fn reckless_profile() -> ModernAgentProfile {
    serde_json::from_str(include_str!(
        "../../../packages/kshvi-agents/data/modern-profiles/command-reckless.json"
    ))
    .expect("безрассудный профиль читается")
}

#[test]
fn boldness_profiles_validate_and_change_which_options_exist() {
    cautious_profile()
        .validate()
        .expect("осторожный профиль проходит проверку");
    bold_profile()
        .validate()
        .expect("дерзкий профиль проходит проверку");
    reckless_profile()
        .validate()
        .expect("безрассудный профиль проходит проверку");

    let mut cautious_fixture = modern_fixture();
    cautious_fixture.profile = cautious_profile();
    cautious_fixture.projection.observations[0].strength = Some(1.2);
    cautious_fixture.projection.own_forces[0].mps.confidence = Some(0.6);
    cautious_fixture.projection.own_forces[0].mps.stress = Some(0.3);
  let cautious_options: Vec<_> = evaluate_choices(&cautious_fixture)
        .options
        .into_iter()
        .map(|item| item.id)
        .collect();
    assert!(!cautious_options.iter().any(|id| id == "advance"));

    let mut bold_fixture = modern_fixture();
    bold_fixture.profile = bold_profile();
    bold_fixture.projection.observations[0].strength = Some(1.2);
    bold_fixture.projection.own_forces[0].mps.confidence = Some(0.6);
    bold_fixture.projection.own_forces[0].mps.stress = Some(0.3);
    let bold_options: Vec<_> = evaluate_choices(&bold_fixture)
        .options
        .into_iter()
        .map(|item| item.id)
        .collect();
    assert!(bold_options.iter().any(|id| id == "advance"));

    let mut reckless_fixture = modern_fixture();
    reckless_fixture.profile = reckless_profile();
    reckless_fixture.projection.observations[0].strength = Some(1.2);
    reckless_fixture.projection.own_forces[0].mps.confidence = Some(0.6);
    reckless_fixture.projection.own_forces[0].mps.stress = Some(0.3);
    let reckless_options: Vec<_> = evaluate_choices(&reckless_fixture)
        .options
        .into_iter()
        .map(|item| item.id)
        .collect();
    assert!(reckless_options.iter().any(|id| id == "advance"));
}