// Length and range caps for Server Action input. Kept in a dependency-free
// module so client inputs can set matching `maxLength` attributes; the server
// enforces them via normalizeText / input-validation.ts.
export const INPUT_LIMITS = {
  todoTitle: 200,
  todoListName: 60,
  inventoryKind: 50,
  inventoryName: 200,
  inventorySize: 50,
  inventoryDetail: 1000,
  inventoryPurchasedFrom: 200,
  inventoryUrl: 2000,
  inventoryQuantityMax: 9999,
  inventoryPriceMax: 1_000_000,
  eventTitle: 200,
  eventDescription: 2000,
  anecdoteContent: 5000,
  circleName: 50,
  apiTokenName: 50,
  apiTokenMaxActive: 10,
  pronosticTitle: 200,
  pronosticDescription: 1000,
  pronosticChoice: 100,
  pronosticChoicesMin: 2,
  pronosticChoicesMax: 20,
  personName: 50,
  nickname: 50,
  relationToBaby: 50,
  bugReportDescription: 5000,
  userAgent: 512,
} as const

// Allowed lifetimes for an API token, in days; null (never) is the third option.
export const API_TOKEN_EXPIRY_DAYS = [30, 90] as const
