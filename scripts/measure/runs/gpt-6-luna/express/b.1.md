```text
surface("release_features")
$/features = [{name: "Dark mode", include: true, note: ""}, {name: "CSV export", include: true, note: ""}, {name: "SSO login", include: false, note: "Blocked until next quarter"}, {name: "Offline mode", include: false, note: ""}, {name: "Push notifications", include: false, note: ""}, {name: "Audit log", include: false, note: ""}]
$/timing = []
root = Column([List(_template($/features, item)), timing, send])
item = Column([Text($name), CheckBox("Include in next release", $include), TextField("Memo for this feature", $note)])
timing = ChoicePicker("Release timing", "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Next sprint", value: "next_sprint"}, {label: "Later", value: "later"}], $/timing)
send = Button(Text("Submit"), "primary", Event("submit", {features: $/features, timing: $/timing}, userMessage="Decide which features to include in the next release, add feature memos, and choose release timing"))
```
