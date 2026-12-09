```
surface("release-scope")
$/features = [{name: "Dark mode", include: true, note: ""}, {name: "CSV export", include: true, note: ""}, {name: "SSO login", include: false, note: ""}, {name: "Offline mode", include: false, note: ""}, {name: "Push notifications", include: false, note: ""}]
$/release = []
root = Column([List(_template($/features, item)), when, send])
item = Column([Text($name), CheckBox("Include in next release", $include), TextField("Memo for this feature", $note)])
when = ChoicePicker("Release timing", "mutuallyExclusive", [{label: "This sprint", value: "this_sprint"}, {label: "Next sprint", value: "next_sprint"}, {label: "Later", value: "later"}], $/release)
send = Button(Text("Submit"), "primary", Event("submit", {features: $/features, release: $/release}, userMessage="Chose which features ship in the next release and when"))
```
