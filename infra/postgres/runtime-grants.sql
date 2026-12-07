-- Execute as the migration owner. Pass -v runtime_role=tapora_runtime to psql.
\set ON_ERROR_STOP on
BEGIN;
REVOKE ALL ON SCHEMA tapora FROM PUBLIC;
GRANT USAGE ON SCHEMA tapora TO :"runtime_role";

GRANT SELECT ON
  tapora."User", tapora."Merchant", tapora."Store", tapora."Terminal",
  tapora."StaffMembership", tapora."Receipt", tapora."ReceiptItem", tapora."ClaimToken",
  tapora."AuditLog", tapora."AdvancedMutation", tapora."AdvancedEvent",
  tapora."Product", tapora."ComparableProduct", tapora."InventoryStock", tapora."InventoryMovement",
  tapora."Refund", tapora."LoyaltyProgram", tapora."LoyaltyAward", tapora."LoyaltyEntry",
  tapora."SpendingCategory", tapora."ReceiptCategory", tapora."Warranty", tapora."ShoppingList",
  tapora."ShoppingListItem", tapora."FamilyShare", tapora."PartnerOffer", tapora."AssistantConsent",
  tapora."TelegramSetting", tapora."TelegramDelivery", tapora."PilotReadiness"
TO :"runtime_role";

GRANT INSERT ON
  tapora."Receipt", tapora."ReceiptItem", tapora."ClaimToken",
  tapora."AuditLog", tapora."AdvancedMutation", tapora."AdvancedEvent", tapora."InventoryMovement",
  tapora."Refund", tapora."LoyaltyAward", tapora."LoyaltyEntry", tapora."SpendingCategory",
  tapora."ComparableProduct"
TO :"runtime_role";
GRANT INSERT, UPDATE ON
  tapora."Store", tapora."StaffMembership", tapora."Product",
  tapora."InventoryStock", tapora."LoyaltyProgram", tapora."FamilyShare",
  tapora."PartnerOffer", tapora."AssistantConsent", tapora."TelegramSetting", tapora."TelegramDelivery"
TO :"runtime_role";
GRANT INSERT, UPDATE, DELETE ON
  tapora."ReceiptCategory", tapora."Warranty", tapora."ShoppingList", tapora."ShoppingListItem"
TO :"runtime_role";

GRANT INSERT (id) ON tapora."User" TO :"runtime_role";
GRANT UPDATE ("claimedById", "claimedAt") ON tapora."Receipt" TO :"runtime_role";
GRANT UPDATE ("consumedAt", "revokedAt") ON tapora."ClaimToken" TO :"runtime_role";
GRANT UPDATE ("resourceId") ON tapora."AdvancedMutation" TO :"runtime_role";
GRANT DELETE ON tapora."StaffMembership" TO :"runtime_role";

-- PostgreSQL requires UPDATE privilege on a column to take FOR SHARE row locks.
GRANT UPDATE (name) ON tapora."Terminal" TO :"runtime_role";

-- Customer Telegram and OAuth state stay in the private schema.
GRANT SELECT, INSERT, UPDATE ON tapora."TelegramCustomer", tapora."TelegramNotice" TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE, DELETE ON tapora."TelegramAuthChallenge" TO :"runtime_role";
GRANT SELECT, INSERT, DELETE ON tapora."TelegramUpdate" TO :"runtime_role";
GRANT SELECT, INSERT ON tapora."TelegramCampaign" TO :"runtime_role";
GRANT SELECT ON tapora."CashbackSettlement" TO :"runtime_role";
GRANT SELECT, INSERT ON tapora."HandoffSession", tapora."HandoffConnection" TO :"runtime_role";
GRANT UPDATE ("cancelledAt", "completedAt") ON tapora."HandoffSession" TO :"runtime_role";
GRANT UPDATE ("approvedAt", "guestUntil", "savedAt") ON tapora."HandoffConnection" TO :"runtime_role";
GRANT SELECT, INSERT ON tapora."BusinessApplication", tapora."StaffInvitation" TO :"runtime_role";
GRANT UPDATE ("fullName", phone, "businessName", stir, details, "branchName", state, "merchantId", "reviewedAt")
ON tapora."BusinessApplication" TO :"runtime_role";
GRANT UPDATE ("consumedAt", "acceptedById", "revokedAt") ON tapora."StaffInvitation" TO :"runtime_role";
GRANT INSERT ON tapora."Merchant", tapora."Terminal" TO :"runtime_role";
GRANT UPDATE (name, "suspendedAt") ON tapora."Merchant" TO :"runtime_role";
GRANT UPDATE (active, "credentialHash") ON tapora."Terminal" TO :"runtime_role";
GRANT UPDATE ("suspendedAt") ON tapora."User" TO :"runtime_role";
COMMIT;
