```
surface("dependency_upgrades")
$/deps = [{name: "React 19", decision: [], note: ""}, {name: "Node 22", decision: [], note: ""}, {name: "ESLint 9", decision: [], note: ""}]
$/regression = []
$/window = []
root = Column([intro, List(_template($/deps, item)), regression, window, send])
intro = Text("Decide on each pending dependency upgrade, then set the testing and rollout options.")
item = Card(Column([Text($name), ChoicePicker("Upgrade decision", "mutuallyExclusive", [{label: "Upgrade now", value: "now"}, {label: "Defer", value: "defer"}, {label: "Skip", value: "skip"}], $decision, ?required("Choose one option")), TextField("Note", $note, "Optional", "longText")]))
regression = ChoicePicker("Run the full regression suite before merging?", "mutuallyExclusive", [{label: "Yes", value: "yes"}, {label: "No", value: "no"}], $/regression, ?required("Choose yes or no"))
window = ChoicePicker("Rollout window", "mutuallyExclusive", [{label: "Weekday", value: "weekday"}, {label: "Weekend", value: "weekend"}], $/window, ?required("Choose a rollout window"))
send = Button(Text("Submit"), "primary", Event("submit", {deps: $/deps, regression: $/regression, window: $/window}, userMessage="Decided the dependency upgrades, regression testing and rollout window"), ?required($/window, "Choose a rollout window"))
```
