```
surface("release_scope")
$/features = [{name: "Dark mode", include: true, note: ""}, {name: "CSV export", include: true, note: ""}, {name: "SSO login", include: false, note: ""}, {name: "Offline mode", include: false, note: ""}, {name: "Push notifications", include: false, note: ""}]
$/release = []
root = Column([intro, List(_template($/features, item)), when, send])
intro = Text("Pick the features for the next release. Dark mode and CSV export are recommended and already ticked.")
item = Card(Column([Text($name), CheckBox("Include in next release", $include), TextField("Memo", $note, "Optional", "longText")]))
when = ChoicePicker("Release timing", "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Next sprint", value: "next_sprint"}, {label: "Later", value: "later"}], $/release, ?required("Choose a release timing"))
send = Button(Text("Submit"), "primary", Event("submit", {features: $/features, release: $/release}, userMessage="Chose which features go into the next release and when it ships"), ?required($/release, "Choose a release timing"))
```
