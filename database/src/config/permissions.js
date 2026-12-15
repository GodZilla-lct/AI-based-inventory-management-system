'use strict';
/**
 * Permission strings (PBAC) and the default role definitions used by the seed script.
 * Roles live in the `roles` collection, so an admin can change these later without a deploy.
 *
 * dataScope (ABAC):
 *   all                 -> every location and record
 *   assigned_locations  -> only records whose locationId is in user.locationIds
 *   own_retailer        -> only records whose retailerId equals user.retailerId
 * Field-level rule: users without `variant:read_cost` never receive costPrice / unitCost / profit.
 */

const PERMISSIONS = Object.freeze({
  // users and roles
  'user:read': 'View users',
  'user:manage': 'Create, edit, deactivate users',
  'role:manage': 'Edit roles and their permissions',
  'settings:manage': 'Change system settings',
  // catalogue
  'product:read': 'View products and variants',
  'product:manage': 'Create and edit products, variants, categories',
  'variant:read_cost': 'See cost price and profit',
  // locations and stock
  'location:manage': 'Create and edit warehouses and shops',
  'stock:read': 'View stock levels and movements',
  'stock:receive': 'Receive new stock into a location',
  'stock:adjust': 'Adjust stock with a reason',
  'stock:transfer': 'Create and dispatch stock transfers',
  'stock:transfer_receive': 'Receive an incoming transfer',
  // retailers
  'retailer:read': 'View retailers',
  'retailer:manage': 'Create and edit retailers and credit terms',
  // sales
  'sale:read': 'View sales',
  'sale:create': 'Create shop sales',
  'sale:cancel': 'Cancel a sale (restores stock)',
  'sale:return': 'Process returns',
  'retailer_order:create': 'Create retailer orders',
  'retailer_order:approve_credit': 'Approve orders over a retailer credit limit',
  // payments and receipts
  'payment:read': 'View payments',
  'payment:record': 'Record a payment against a sale',
  'payment:confirm': 'Confirm a pending payment (COD, bank transfer)',
  'payment:refund': 'Refund a payment',
  'receipt:read': 'View receipts',
  // other modules
  'dashboard:read': 'View dashboard',
  'report:read': 'View reports',
  'audit:read': 'View the audit log',
  'notification:read': 'Receive notifications',
  'chat:use': 'Use the assistant',
  'dispatch:read': 'View dispatches',
  'dispatch:manage': 'Create and update dispatches',
  'supplier:manage': 'Manage suppliers and purchase orders',
});

const ALL = Object.keys(PERMISSIONS);

const DEFAULT_ROLES = [
  {
    key: 'admin',
    name: 'Admin',
    description: 'Owner or system administrator. Full access to every location.',
    dataScope: 'all',
    permissions: ALL,
  },
  {
    key: 'inventory_manager',
    name: 'Inventory manager',
    description: 'Runs the warehouse: catalogue, stock receiving, transfers and retailer orders.',
    dataScope: 'all',
    permissions: [
      'product:read', 'product:manage', 'variant:read_cost',
      'stock:read', 'stock:receive', 'stock:adjust', 'stock:transfer', 'stock:transfer_receive',
      'retailer:read', 'retailer:manage', 'retailer_order:create', 'sale:read', 'sale:cancel', 'sale:return',
      'payment:read', 'payment:record', 'payment:confirm', 'receipt:read',
      'dashboard:read', 'report:read', 'notification:read', 'chat:use',
      'dispatch:read', 'dispatch:manage', 'supplier:manage', 'user:read',
    ],
  },
  {
    key: 'shop_manager',
    name: 'Shop manager',
    description: 'Runs one or more shops: sales, returns, refunds, stock at own shop.',
    dataScope: 'assigned_locations',
    permissions: [
      'product:read', 'stock:read', 'stock:adjust', 'stock:transfer_receive',
      'sale:read', 'sale:create', 'sale:cancel', 'sale:return',
      'payment:read', 'payment:record', 'payment:confirm', 'payment:refund', 'receipt:read',
      'dashboard:read', 'report:read', 'notification:read', 'chat:use', 'user:read', 'dispatch:read',
    ],
  },
  {
    key: 'salesperson',
    name: 'Salesperson',
    description: 'Shop floor staff: create sales and take payments at their shop. No cost prices.',
    dataScope: 'assigned_locations',
    permissions: [
      'product:read', 'stock:read', 'sale:read', 'sale:create',
      'payment:read', 'payment:record', 'receipt:read', 'notification:read', 'chat:use',
    ],
  },
  {
    key: 'retailer',
    name: 'Retailer',
    description: 'Business customer. Sees only their own orders, payments, receipts and balance.',
    dataScope: 'own_retailer',
    permissions: ['product:read', 'sale:read', 'payment:read', 'receipt:read', 'notification:read', 'chat:use', 'dispatch:read'],
  },
];

module.exports = { PERMISSIONS, ALL_PERMISSIONS: ALL, DEFAULT_ROLES };
