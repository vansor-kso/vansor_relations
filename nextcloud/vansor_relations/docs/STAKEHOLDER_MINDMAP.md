# Stakeholder mindmaps

Open **Stakeholders → Mindmap**. **Full network** contains the accessible active people and organisations, including records without map coordinates or connections. The graph uses the same canonical records as the address book. Explicit relationship records and a person's saved organisation provide its links.

## Save a smaller mindmap

Choose **New mindmap**, name it (for example **Example suppliers** or **Example research group**), optionally describe its purpose, and select its starting stakeholders. Choose one of three scopes:

- **Selected stakeholders only**: a fixed membership set; only connections between those stakeholders are drawn.
- **Also one connection away**: the selected stakeholders and their direct neighbours.
- **Also two connections away**: the selected stakeholders and their neighbours up to two steps away.

A map can have up to 100 starting stakeholders. Neighbour expansion follows current accessible relationships, so a newly added person linked to the selected organisation can appear automatically. It does not infer a relationship from similar names or topics. Full network is not subject to the 100 starting-member limit.

Use the **Mindmap** selector to switch between the full network and saved maps. Choosing a map clears temporary graph filters and search. Filters and temporary focus can then narrow the displayed map further. The selected map is a browser-session preference; its name, description, membership and expansion setting are saved in the workspace.

**Edit mindmap** changes the saved name, description, starting members and expansion. **Archive mindmap** archives only the view; it does not archive or delete any stakeholder or connection. The normal record revision rules protect concurrent edits. If someone changes the same view first, close and reopen the editor before applying the intended change.

## Details and accessibility

Hover or keyboard-focus a stakeholder card or connection for its preview. Labels and values use a bounded, wrapping layout inside the native Nextcloud shell. Open details for the full record, documents, dates and tasks. Preview actions support keyboard focus and the pointer transition from the graph to the preview.

The graph supports pan, zoom, Fit all and temporary card arrangement. Arrow keys pan the focused graph; plus/minus zoom; Home fits its visible nodes. Card positions are temporary and are not saved as business information.

## Data contract for agents

A named mindmap is an ordinary revisioned `view` record:

```json
{
  "kind": "view",
  "name": "Example research group",
  "data": {
    "viewType": "stakeholder-mindmap",
    "description": "Our research network",
    "relatedIds": ["existing-organisation-id", "existing-person-id"],
    "filters": { "mindmapDepth": 1 }
  }
}
```

Use existing authorised person/organisation IDs. `relatedIds` contains 1–100 starting members; `mindmapDepth` is the integer 0, 1 or 2 and defaults to 0. No extra filter keys are accepted for this view type. Membership uses the normal reference index, transitive record access checks and portable import remapping. A saved view grants no access to the records it references. Imports remain create-only; updating a saved map uses its current record ID and revision.

Do not create a second stakeholder record just to place someone in another map. The same person can be included in several named views. A named view is not a new factual relationship; create a relationship record only when the connection itself has evidence.

Implementation: `shared/mindmap-views.js`, native `Domain/MindmapView.php`, `web/lib/mindmap/collections.js` and `web/components/mindmap/MindmapCollections.vue`.
