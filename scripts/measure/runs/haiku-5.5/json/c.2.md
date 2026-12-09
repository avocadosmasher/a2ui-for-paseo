```json
{
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "upgrades",
        "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
        "components": [
          {"id": "root", "component": "Column", "children": ["dep_list", "regression", "window", "submit"]},
          {"id": "dep_list", "component": "List", "children": {"componentId": "dep_item", "path": "/dependencies"}},
          {"id": "dep_item", "component": "Column", "children": ["dep_name", "dep_decision", "dep_note"]},
          {"id": "dep_name", "component": "Text", "text": {"@path": "name"}},
          {"id": "dep_decision", "component": "ChoicePicker", "label": "Decision for this upgrade", "variant": "mutuallyExclusive", "options": [
            {"label": "Upgrade now", "value": "upgrade_now"},
            {"label": "Defer", "value": "defer"},
            {"label": "Skip", "value": "skip"}
          ], "value": {"@path": "decision"}},
          {"id": "dep_note", "component": "TextField", "label": "Note for this upgrade", "variant": "shortText", "value": {"@path": "note"}, "placeholder": "Optional note"},
          {"id": "regression", "component": "ChoicePicker", "label": "Run the full regression suite before merging", "variant": "mutuallyExclusive", "options": [
            {"label": "Yes", "value": "yes"},
            {"label": "No", "value": "no"}
          ], "value": {"@path": "/regression"}},
          {"id": "window", "component": "ChoicePicker", "label": "Rollout window", "variant": "mutuallyExclusive", "options": [
            {"label": "Weekday", "value": "weekday"},
            {"label": "Weekend", "value": "weekend"}
          ], "value": {"@path": "/rolloutWindow"}},
          {"id": "submit", "component": "Button", "child": "submit_text", "variant": "primary", "action": {"event": {"name": "submit", "userMessage": "Decided the handling of the React 19, Node 22 and ESLint 9 upgrades, whether to run the full regression suite before merging, and the rollout window", "context": {"dependencies": {"@path": "/dependencies"}, "regression": {"@path": "/regression"}, "rolloutWindow": {"@path": "/rolloutWindow"}}}}, "@checks": [
            {"condition": {"@call": "required", "args": {"value": {"@path": "/rolloutWindow"}}}, "message": "Choose a rollout window (weekday or weekend) to submit."}
          ]},
          {"id": "submit_text", "component": "Text", "text": "Submit"}
        ],
        "dataModel": {
          "dependencies": [
            {"name": "React 19", "decision": [], "note": ""},
            {"name": "Node 22", "decision": [], "note": ""},
            {"name": "ESLint 9", "decision": [], "note": ""}
          ],
          "regression": [],
          "rolloutWindow": []
        }
      }
    }
  ]
}
```
