INSERT INTO role_permissions (role_id, permission)
SELECT rp.role_id, 'sales.view_all'
FROM role_permissions rp
JOIN roles r ON r.id = rp.role_id
WHERE rp.permission = 'sales.view' AND NOT (r.name = 'Front desk' AND r.is_system)
ON CONFLICT DO NOTHING;

DELETE FROM role_permissions
WHERE permission = 'inventory.view'
  AND role_id IN (SELECT id FROM roles WHERE name = 'Front desk' AND is_system);
