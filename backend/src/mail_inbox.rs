//! Dashboard-local inbox groups and the initial priority for unlabelled mail.
use super::*;
use std::collections::HashSet;

pub(super) fn groups(d: &V) -> V {
    let ids = accounts(d).iter().map(account_id).collect::<HashSet<_>>();
    // Disconnecting a mailbox never leaves a dead address in the switcher.
    V::Array(
        arr(&d["inboxGroups"])
            .iter()
            .filter_map(|group| {
                let mut group = group.clone();
                let members = group["accounts"].as_array_mut()?;
                members.retain(|id| ids.contains(st(id)));
                (!members.is_empty()).then_some(group)
            })
            .collect(),
    )
}

pub(super) fn save(d: &mut V, v: &V) -> Result<V> {
    if groups(d) != v["previous"] {
        return fail(
            409,
            "Inbox groups changed. Reopen the editor to see the latest groups.",
        );
    }
    let ids = accounts(d).iter().map(account_id).collect::<HashSet<_>>();
    let mut keys = HashSet::new();
    let mut names = HashSet::new();
    let mut clean = vec![];
    let Some(list) = v["groups"].as_array().filter(|g| g.len() <= 64) else {
        return fail(422, "Use up to 64 inbox groups.");
    };
    for g in list {
        let id = st(&g["id"]);
        let name = st(&g["name"]).trim();
        if !hex_id(id, 32)
            || !keys.insert(id)
            || name.is_empty()
            || name.chars().count() > 48
            || name.chars().any(char::is_control)
            || name.eq_ignore_ascii_case("All inboxes")
            || !names.insert(name.to_lowercase())
        {
            return fail(
                422,
                "Give each group a different name of up to 48 characters.",
            );
        }
        let members = arr(&g["accounts"]);
        let mut seen = HashSet::new();
        if members.is_empty()
            || members
                .iter()
                .any(|m| !ids.contains(st(m)) || !seen.insert(st(m)))
        {
            return fail(422, "Choose at least one connected inbox for each group.");
        }
        clean.push(json!({"id":id, "name":name, "accounts":members}));
    }
    d["inboxGroups"] = json!(clean);
    Ok(json!({"groups":clean}))
}

// Read status stays independent. Manual choices and approved AI labels override
// this local first pass when the workspace or a search page is assembled.
pub(super) fn priority(address: &str, subject: &str, body: &str, bulk: bool) -> &'static str {
    let sender = address.split('@').next().unwrap_or("").to_ascii_lowercase();
    let action = r"(?i)\b(action (required|needed|requested)|requires? (your )?(attention|approval)|please (respond|reply|review|confirm|verify|sign|approve|pay)|payment (failed|due|declined)|account (suspended|locked)|invoice overdue|uitnodiging|invitation to|build failed|deployment failed|overdue|past due|failed payment|password reset|security alert|unusual (activity|sign.in)|verification code|review requested|requested (your |a )?review|deadline|actie (nodig|vereist)|bevestig (je|uw)|betaling mislukt|herinnering betaling|betaalverzoek|inlogcode|verificatiecode|beveiligingswaarschuwing)\b";
    if matches_re(action, subject) {
        return "needs";
    }
    if bulk
        || matches_re(
            r"(?i)\b(newsletter|nieuwsbrief|daily digest|weekly (digest|summary|roundup|update|report)|monthly (report|summary|update)|daily (report|summary|update)|status update|payment (received|successful)|payment confirmation|your order|track your order|order delivered|pakket is (bezorgd|onderweg)|ontvangstbevestiging|betaling ontvangen|factuur betaald|weekoverzicht|order confirm(ation|ed)|your receipt|order shipped|delivery update|bestelbevestiging|verzendbevestiging|automatisch antwoord|out of office|release notes|changelog|build succeeded)\b",
            subject,
        )
    {
        return "fyi";
    }
    let intro = cut(body, 600);
    if matches_re(action, &intro)
        || matches_re(
            r"(?i)\b(can you|could you|would you|let me know|kun je|kan je|zou je|laat (me|ons) weten)\b",
            &intro,
        )
    {
        return "needs";
    }
    if matches_re(
        r"^(no[._-]?reply|do[._-]?not[._-]?reply|notifications?|updates?|news(letter)?|mailer|marketing|receipts?|digest|noreaction)([+._-]|$)",
        &sender,
    ) || matches_re(
        r"(?i)\b(unsubscribe|uitschrijven|afmelden voor deze nieuwsbrief)\b",
        body,
    ) {
        return "fyi";
    }
    // Err on the side of showing personal mail until the user handles it.
    "needs"
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn priority_is_independent_of_read_state() {
        for (addr, subject, body, bulk, want) in [
            (
                "alex@example.org",
                "About tomorrow",
                "Could you check this?",
                false,
                "needs",
            ),
            (
                "updates@example.org",
                "Weekly digest",
                "Can you believe it?",
                true,
                "fyi",
            ),
            ("no-reply@example.org", "Payment failed", "", true, "needs"),
            (
                "notifications@example.org",
                "Shipping update",
                "",
                false,
                "fyi",
            ),
            ("news@example.org", "Actie vereist", "", true, "needs"),
            ("info@example.org", "Nieuwsbrief", "", false, "fyi"),
            (
                "alex@example.org",
                "Planning",
                "Kun je reageren?",
                false,
                "needs",
            ),
        ] {
            assert_eq!(priority(addr, subject, body, bulk), want);
        }
    }
    #[test]
    fn groups_are_profile_scoped_and_reject_stale_or_unknown_members() {
        let mut d = json!({"accounts":[{"user":"a@example.org","host":"imap.example.org"},{"user":"b@example.org","host":"imap.example.org"}]});
        let ids = accounts(&d).iter().map(account_id).collect::<Vec<_>>();
        let mut edit =
            json!({"previous":[],"groups":[{"id":"a".repeat(32),"name":"Studio","accounts":ids}]});
        let expected = save(&mut d, &edit).unwrap();
        assert_eq!(groups(&d), expected["groups"]);
        assert!(save(&mut d, &edit).is_err());
        edit["previous"] = groups(&d);
        edit["groups"][0]["accounts"] = json!(["unknown"]);
        assert!(save(&mut d, &edit).is_err());
        d["accounts"].as_array_mut().unwrap().pop();
        assert_eq!(groups(&d)[0]["accounts"], json!([ids[0]]));
        assert_eq!(groups(&json!({})), json!([]));
    }
}
