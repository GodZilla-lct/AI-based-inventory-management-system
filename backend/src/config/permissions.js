// Permission strings (PBAC). Roles are stored as data in the `roles` collection;
// this file is the catalogue of every permission and the default role mapping used by the seed.
const PERMISSIONS = {
  'users:read': 'View users and roles',
  'users:manage': 'Create, edit and deactivate users; edit role permissions',
  'product:read': 'View products and variants',
  'product:write': 'Create and edit products and variants',
  'product:view_cost': 'See cost price and margin',
  'location:read': 'View locations',
  'location:write': 'Create and edit locations',
  'stock:read': 'View stock levels and movements',
  'stock:adjust': 'Adjust stock with a reason',
  'stock:receive': 'Receive new stock',
  'transfer:request': 'Request a stock transfer',
  'transfer:approve': 'Approve, complete or reject transfers',
  'retailer:read': 'View retailers',
  'retailer:write': 'Create and edit retailers',
  'supplier:read': 'View suppliers',
  'supplier:write': 'Create and edit suppliers',
  'sale:read': 'View sales and orders',
  'sale:create': 'Create shop sales',
  'order:create': 'Create retailer orders',
  'sale:cancel': 'Cancel a sale and restore stock',
  'sale:return': 'Take back returned items and refund or reduce the balance',
  'credit:override': 'Allow a retailer order over the credit limit',
  'payment:read': 'View payments',
  'payment:record': 'Record payments',
  'payment:confirm': 'Confirm or fail pending payments (COD, bank)',
  'payment:refund': 'Refund payments',
  'dispatch:read': 'View deliveries, drivers, routes and the live map',
  'dispatch:manage': 'Assign drivers and vehicles and move deliveries through their steps',
  'receipt:read': 'View and verify receipts',
  'dashboard:read': 'View dashboard and reports',
  'audit:read': 'View the audit log',
  'chat:use': 'Use the assistant',
  'account:own': 'Retailer self-service account (own orders and payments)',
};

const ALL = Object.keys(PERMISSIONS);

const DEFAULT_ROLES = [
  { key: 'admin', name: 'Admin', dataScope: 'all', permissions: ALL.filter((p) => p !== 'account:own') },
  {
    key: 'inventory_manager', name: 'Inventory manager', dataScope: 'all',
    permissions: ['product:read', 'product:write', 'product:view_cost', 'location:read', 'stock:read', 'stock:adjust',
      'stock:receive', 'transfer:request', 'transfer:approve', 'retailer:read', 'supplier:read', 'supplier:write', 'sale:read', 'receipt:read',
      'dispatch:read', 'dispatch:manage',
      'dashboard:read', 'chat:use'],
  },
  {
    key: 'shop_manager', name: 'Shop manager', dataScope: 'assigned_locations',
    permissions: ['product:read', 'location:read', 'stock:read', 'transfer:request', 'retailer:read', 'sale:read',
      'sale:create', 'sale:cancel', 'sale:return', 'payment:read', 'payment:record', 'payment:confirm', 'payment:refund',
      'receipt:read', 'dashboard:read', 'chat:use'],
  },
  {
    key: 'salesperson', name: 'Salesperson', dataScope: 'assigned_locations',
    permissions: ['product:read', 'location:read', 'stock:read', 'sale:read', 'sale:create', 'payment:read',
      'payment:record', 'receipt:read', 'dashboard:read', 'chat:use'],
  },
  {
    // Warehouse dispatch staff: run deliveries and see the map, nothing about money or stock edits.
    key: 'dispatcher', name: 'Dispatch staff', dataScope: 'all',
    permissions: ['dispatch:read', 'dispatch:manage', 'location:read', 'retailer:read', 'product:read', 'chat:use'],
  },
  {
    key: 'retailer', name: 'Retailer', dataScope: 'own_retailer',
    permissions: ['product:read', 'receipt:read', 'account:own', 'chat:use'],
  },
];

module.exports = { PERMISSIONS, ALL_PERMISSIONS: ALL, DEFAULT_ROLES };
