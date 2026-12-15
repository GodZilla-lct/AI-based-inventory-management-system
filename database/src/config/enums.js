'use strict';
/** Every enum used by the schemas, in one place so the API (Zod) and UI can import the same lists. */

module.exports = Object.freeze({
  ROLE_KEYS: ['admin', 'inventory_manager', 'shop_manager', 'salesperson', 'retailer'],
  DATA_SCOPES: ['all', 'assigned_locations', 'own_retailer'],
  USER_STATUS: ['active', 'inactive', 'locked'],

  LOCATION_TYPES: ['warehouse', 'shop'],
  RECORD_STATUS: ['active', 'inactive'],

  GENDERS: ['men', 'women', 'kids', 'unisex'],
  SEASONS: ['summer', 'winter', 'spring', 'autumn', 'all_season'],
  PRODUCT_STATUS: ['draft', 'active', 'archived'],
  VARIANT_STATUS: ['active', 'discontinued'],
  SIZES: ['XS', 'S', 'M', 'L', 'XL', 'XXL', '2-3Y', '4-5Y', '6-7Y', '8-9Y', '10-11Y', '12-13Y', 'FREE'],

  // Signed quantity rules: + for in, - for out (enforced in StockMovement schema)
  MOVEMENT_TYPES: {
    opening: +1,
    receive: +1,        // goods received at warehouse (from production or a supplier PO)
    sale: -1,
    sale_return: +1,    // restockable items returned
    cancel_restore: +1, // sale cancelled or payment failed before completion
    adjustment_in: +1,
    adjustment_out: -1, // damaged, lost, count correction
    transfer_out: -1,
    transfer_in: +1,
    reconcile: 0,       // either sign; only the nightly job writes it, after a manual review
  },
  ADJUSTMENT_REASONS: ['count_correction', 'damaged', 'lost_or_stolen', 'returned_by_customer', 'sample', 'other'],

  TRANSFER_STATUS: ['draft', 'in_transit', 'received', 'partially_received', 'cancelled'],

  RETAILER_STATUS: ['active', 'on_hold', 'blocked'],

  SALE_CHANNELS: ['shop', 'retailer'],
  SALE_STATUS: ['pending_approval', 'confirmed', 'completed', 'cancelled'],
  PAYMENT_SUMMARY_STATUS: ['unpaid', 'partial', 'paid', 'partially_refunded', 'refunded'],
  RETURN_SUMMARY_STATUS: ['none', 'partial', 'full'],
  FULFILMENT_STATUS: ['not_required', 'pending', 'packed', 'dispatched', 'delivered', 'returned'],

  PAYMENT_METHODS: ['cash', 'cod', 'bank_transfer', 'jazzcash', 'easypaisa', 'card', 'credit_note'],
  PAYMENT_KINDS: ['payment', 'refund'],
  PAYMENT_STATUS: ['pending', 'completed', 'failed', 'cancelled', 'refunded', 'partially_refunded'],
  // Allowed transitions (anything else is rejected by Payment.assertTransition)
  PAYMENT_TRANSITIONS: {
    pending: ['completed', 'failed', 'cancelled'],
    completed: ['refunded', 'partially_refunded'],
    partially_refunded: ['refunded', 'partially_refunded'],
    failed: [],
    cancelled: [],
    refunded: [],
  },
  PAYMENT_PROVIDERS: ['manual', 'mock', 'jazzcash_sandbox', 'easypaisa_sandbox'],

  RECEIPT_TYPES: ['receipt', 'credit_note'],

  RETURN_STATUS: ['completed', 'cancelled'],
  RETURN_CONDITIONS: ['restockable', 'damaged'],
  REFUND_MODES: ['cash_refund', 'store_credit', 'reduce_balance'],

  NOTIFICATION_TYPES: [
    'low_stock', 'out_of_stock', 'transfer_incoming', 'transfer_received', 'payment_completed',
    'payment_failed', 'credit_approval_needed', 'credit_limit_near', 'payment_overdue', 'dispatch_status',
    'reconcile_mismatch', 'system',
  ],
  SEVERITIES: ['info', 'warning', 'critical'],

  DISPATCH_STATUS: ['processing', 'packed', 'dispatched', 'in_transit', 'delivered', 'delayed', 'cancelled', 'returned'],
  CHAT_ROLES: ['user', 'assistant', 'tool', 'system'],
  JOB_TYPES: ['stock_reconcile', 'retailer_balance_reconcile', 'low_stock_scan', 'trend_refresh', 'overdue_scan', 'backup'],
  JOB_STATUS: ['running', 'succeeded', 'failed', 'partial'],
  PO_STATUS: ['draft', 'ordered', 'partially_received', 'received', 'cancelled'],
  REPORT_TYPES: ['stock', 'sales', 'product', 'profit', 'payment', 'dispatch', 'audit', 'retailer_ledger'],
});
