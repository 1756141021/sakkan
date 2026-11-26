// Fixtures that roll the schema version back also remove later columns.
export const dropSessionModel = `
  ALTER TABLE sessions DROP COLUMN model;
  ALTER TABLE sessions DROP COLUMN effort;
  UPDATE events SET payload_json=json_remove(payload_json,'$.model','$.effort') WHERE type='session.updated';
`;
export const dropThreadAnchors = `${dropSessionModel}
  DROP INDEX threads_by_anchor_item;
  ALTER TABLE threads DROP COLUMN anchor_item_id;
  ALTER TABLE threads DROP COLUMN anchor_u;
  ALTER TABLE threads DROP COLUMN anchor_v;
  UPDATE events SET payload_json=json_remove(payload_json,'$.anchor_item_id','$.anchor_u','$.anchor_v')
    WHERE type='thread.updated';
`;
