```json
{
  "messages": [
    {
      "version": "1.0",
      "createSurface": {
        "surfaceId": "scope",
        "catalogId": "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
        "components": [
          {"id": "root", "component": "Column", "children": ["list", "when", "send"]},
          {"id": "list", "component": "List", "children": {"componentId": "item", "path": "/features"}},
          {"id": "item", "component": "Column", "children": ["name", "include", "note"]},
          {"id": "name", "component": "Text", "text": {"@path": "name"}},
          {"id": "include", "component": "CheckBox", "label": "Include in the next release", "value": {"@path": "include"}},
          {"id": "note", "component": "TextField", "label": "Memo for this feature", "value": {"@path": "note"}, "placeholder": "Optional note"},
          {"id": "when", "component": "ChoicePicker", "label": "Release timing", "variant": "mutuallyExclusive", "options": [
            {"label": "This sprint", "value": "this_sprint"},
            {"label": "Next sprint", "value": "next_sprint"},
            {"label": "Later", "value": "later"}
          ], "value": {"@path": "/release"}},
          {"id": "send", "component": "Button", "child": "send_text", "variant": "primary", "action": {"event": {"name": "submit", "userMessage": "Chose which features ship in the next release, their memos, and the release timing", "context": {"features": {"@path": "/features"}, "release": {"@path": "/release"}}}}},
          {"id": "send_text", "component": "Text", "text": "Submit"}
        ],
        "dataModel": {
          "features": [
            {"name": "Dark mode", "include": true, "note": ""},
            {"name": "CSV export", "include": true, "note": ""},
            {"name": "SSO login", "include": false, "note": ""},
            {"name": "Offline mode", "include": false, "note": ""},
            {"name": "Push notifications", "include": false, "note": ""}
          ],
          "release": []
        }
      }
    }
  ]
}
```
