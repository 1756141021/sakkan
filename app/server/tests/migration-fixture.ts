// Fixtures that roll the schema version back also remove later anchor columns.
export const dropThreadAnchors = `
  DROP INDEX threads_by_anchor_item;
  ALTER TABLE threads DROP COLUMN anchor_item_id;
  ALTER TABLE threads DROP COLUMN anchor_u;
  ALTER TABLE threads DROP COLUMN anchor_v;
  UPDATE events SET payload_json=json_remove(payload_json,'$.anchor_item_id','$.anchor_u','$.anchor_v')
    WHERE type='thread.updated';
`;
