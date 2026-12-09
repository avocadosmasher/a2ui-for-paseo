```
surface("dependency-upgrades")
$/upgrades = [{name: "React 19", decision: [], note: ""}, {name: "Node 22", decision: [], note: ""}, {name: "ESLint 9", decision: [], note: ""}]
$/regression = []
$/window = []
root = Column([List(_template($/upgrades, item)), regression, window, send])
item = Column([Text($name), ChoicePicker("Upgrade decision", "mutuallyExclusive", [{label: "Upgrade now", value: "upgrade_now"}, {label: "Defer", value: "defer"}, {label: "Skip", value: "skip"}], $decision, ?required("Choose upgrade now, defer or skip")), TextField("Note", $note)])
regression = ChoicePicker("Run full regression suite before merging?", "mutuallyExclusive", [{label: "Yes", value: "yes"}, {label: "No", value: "no"}], $/regression)
window = ChoicePicker("Rollout window", "mutuallyExclusive", [{label: "Weekday", value: "weekday"}, {label: "Weekend", value: "weekend"}], $/window)
send = Button(Text("Submit"), "primary", Event("submit", {upgrades: $/upgrades, regression_suite: $/regression, rollout_window: $/window}, userMessage="Chose the decision for each dependency upgrade, whether to run the regression suite, and the rollout window"), ?required($/window, "Pick a rollout window"))
```
