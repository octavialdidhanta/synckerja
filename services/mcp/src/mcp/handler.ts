import { attachCtwaToBreakdown } from "../tools/ads/breakdownCtwa";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { z, type ZodRawShape, type ZodTypeAny } from "zod";
import { AuthzError } from "../authz/errors";
import { blockingClaims, linkClaimsAfterWrite, thinkingClaimsSetInput, thinkingClaimsSetResult } from "../tools/thinking/claimsSet";
import { briefTextParts, checkBriefClaims, shotlistVisualParts, type BriefTextPart, type RegistryClaim } from "../tools/content/claimCheck";
import type { RenderDraftRow, RenderDraftSaved, RenderJobDetail, RenderJobPreview, RenderJobSaved, RenderJobsList, RenderPlanStatus } from "../db/render";
import type { McpAuthContext } from "../authz/context";
import type { ContentPlanRow } from "../db/listContentPlans";
import { buildBriefMarkdown } from "../tools/content/briefMarkdown";
import { chosenPillar, monthOfPostDate, pillarsBalanceInput, pillarsBalanceResult, type ListPillarBalance } from "../tools/content/pillarsBalance";
import type { PlanPillarSet } from "../db/contentPillars";
import type { ContentBriefCreated, ContentBriefDetail, ContentBriefRecord, ContentBriefWrite, ContentCatalogRow } from "../db/contentBriefs";
import type { LeadMagnetDeliveryResult, LeadMagnetDraft } from "../db/leadMagnet";
import type {
  ThinkingChain,
  ThinkingCheckResult,
  ThinkingIdeaRow,
  ThinkingMasterRow,
  ThinkingPlanResult,
  ThinkingTree,
} from "../db/thinkingLab";
import type { ThinkingScriptDraft } from "../tools/thinking/scriptInput";
import type { ThinkingPlanDirectInput } from "../tools/thinking/planDirect";
import type { ThinkingWriteResult } from "../db/thinkingWrite";
import type {
  BigThoughtAddWrite,
  BigThoughtLockWrite,
  MasterCatalogWrite,
  MasterCreateWrite,
  TerritoryAddWrite,
  TerritoryLockWrite,
  AngleAddWrite,
  AngleLockWrite,
  IdeaAddWrite,
} from "../tools/thinking/treeWrite";
import type {
  IdeaLockWrite,
  PillarRemoveWrite,
  PillarSetWrite,
  PillarsRecommendRead,
  PillarsRecommendResult,
  PillarWriteResult,
} from "../tools/thinking/pillarWrite";
import type { DefinitionsRead, DefinitionsReadResult } from "../tools/thinking/definitionsRead";
import type {
  MasterUpdateWrite,
  BigThoughtUpdateWrite,
  TerritoryUpdateWrite,
  AngleUpdateWrite,
  IdeaUpdateWrite,
} from "../tools/thinking/treeUpdate";
import type { ThinkingPlanSaveInput } from "../tools/thinking/planSave";
import type { CrmLeadRow, OkrCycleRow, OkrDepartmentRow, OkrObjectiveListRow, OkrObjectiveRow } from "../db/phase1Reads";
import type {
  InboxConversationRow,
  InboxConversationsQuery,
  InboxMessageRow,
  InboxMessagesQuery,
  InboxSummaryQuery,
  InboxSummaryRow,
  InboxCtwaAdRow,
} from "../tools/inbox/inboxQuery";
import type { CommentsQuery, CommentsSource } from "../tools/comments/commentsQuery";
import type {
  AdsAccountRow,
  EmployeeRow,
  ExpenseRow,
  IncomeRow,
  KolCampaignRow,
  KolProfileRow,
  StockRow,
  VisitRow,
} from "../db/phase2Reads";
import type { ExpenseRecord, IncomeRecord } from "../db/phase5Writes";
import type { DepartmentObjectiveRecord, IndividualObjectiveRecord } from "../db/phase3Writes";
import type { PayrollRunRow, PosDailySalesRow } from "../db/payrollPosReads";
import type {
  AssignTaskInput,
  AssignTaskResult,
  CompletedStepRow,
  CreateTaskInput,
  InitiativeRow,
  TakeInitiativeInput,
  TakeInitiativeResult,
  TaskDetail,
  TaskListRow,
  TaskRecord,
  TaskSummary,
  UpdateTaskInput,
  TaskObjectiveLink,
  TaskStepCompletionRecord,
  TaskStepRecord,
  TaskStepRow,
  TaskSubstepRecord,
  TaskSubstepRow,
  WorkloadRow,
} from "../db/dailyTasks";
import type {
  FootageBanInput,
  FootageBanPreview,
  FootageBanSaved,
  FootageBansResult,
  FootageClip,
  FootageClipUpsertInput,
  FootageClipUpsertPreview,
  FootageClipUpsertSaved,
  FootageClipCreateInput,
  FootageClipCreatePreview,
  FootageClipCreateSaved,
  FootageMoveInput,
  FootageMovePreview,
  FootageMoveSaved,
  FootageSceneBatchInput,
  FootageSceneBatchPreview,
  FootageSceneBatchSaved,
  FootageSearchFilters,
  FootageSearchResult,
  FootageUsageInput,
  FootageUsagePreview,
  FootageUsageSaved,
  FootageDeleteInput,
  FootageDeletePreview,
  FootageDeleteSaved,
  FootageRestoreInput,
  FootageRestorePreview,
  FootageRestoreSaved,
} from "../db/footage";
import type {
  CatalogMediaDeleteInput,
  CatalogMediaDeletePreview,
  CatalogMediaDeleteSaved,
  CatalogMediaRestoreInput,
  CatalogMediaRestorePreview,
  CatalogMediaRestoreSaved,
  CatalogStyleUpdateInput,
  CatalogStyleUpdatePreview,
  CatalogStyleUpdateSaved,
  CatalogDocumentUpsertInput,
  CatalogReferenceUpsertPreview,
  CatalogReferenceUpsertSaved,
  CatalogShotJobUpsertPreview,
  CatalogShotJobUpsertSaved,
} from "../db/catalog";
import type { HabitCheckInput, HabitCheckResult, HabitDayRow } from "../db/habits";
import type { TaskStepImageRecord } from "../db/stepImages";
import type { SchedulePlanResult } from "../tools/content/plansSchedule";
import type { AccessClaims } from "../oauth/tokens";
import {
  commentsListInput,
  commentsListResult,
  commentsSummaryInput,
  commentsSummaryResult,
  parseCommentsListQuery,
  parseCommentsSummaryQuery,
  linkedinPerformanceInput,
  linkedinPerformanceResult,
  parseLinkedInPerformanceQuery,
  inboxConversationsInput,
  inboxConversationsResult,
  inboxMessagesInput,
  inboxMessagesResult,
  inboxSummaryInput,
  inboxSummaryResult,
  parseInboxConversationsQuery,
  parseInboxMessagesQuery,
  parseInboxSummaryQuery,
  adsAccountsInput,
  adsAccountsResult,
  adsPerformanceDenial,
  adsPerformanceInput,
  adsPerformanceResult,
  parseAdsPerformanceQuery,
  adsBreakdownInput,
  adsBreakdownResult,
  parseAdsBreakdownQuery,
  adsAudienceInput,
  adsAudienceResult,
  parseAdsAudienceQuery,
  adsSegmentsInput,
  adsSegmentsResult,
  parseAdsSegmentsQuery,
  calendarInput,
  calendarResult,
  contentPlansInput,
  contentPlansResult,
  createExpenseInput,
  createExpenseResult,
  createIncomeInput,
  createIncomeResult,
  createLeadInput,
  createLeadResult,
  createObjectiveInput,
  createObjectiveResult,
  createPlanInput,
  createPlanResult,
  catalogInput,
  catalogResult,
  BRIEF_CREATE_PREVIEW_NEXT_STEP,
  briefCreateConfirmRequest,
  briefCreateFromConfirmation,
  briefCreateSavedNextStep,
  briefWriteFrom,
  fillBriefFromStoryboard,
  createBriefInput,
  createBriefPreviewInput,
  createBriefResult,
  createBriefToolInput,
  getBriefInput,
  getBriefResult,
  BRIEF_UPDATE_HOW_TO_READ,
  briefPreviewArgs,
  briefUpdateFromConfirmation,
  confirmBriefInput,
  previewBriefEdit,
  updateBriefPreviewInput,
  listBriefVoiceInput,
  listBriefVoiceResult,
  getBriefVoiceInput,
  getBriefVoiceResult,
  generateBriefVoiceInput,
  generateBriefVoiceResult,
  queueBriefVoiceAfterCreate,
  cyclesInput,
  cyclesResult,
  departmentsInput,
  departmentsResult,
  createDepartmentObjectiveInput,
  createDepartmentObjectiveResult,
  createIndividualObjectiveInput,
  createIndividualObjectiveResult,
  employeesInput,
  employeesResult,
  expensesInput,
  expensesResult,
  incomeInput,
  incomeResult,
  kolCampaignsInput,
  kolCampaignsResult,
  kolProfilesInput,
  kolProfilesResult,
  leadsInput,
  leadsResult,
  schedulePlanInput,
  schedulePlanResult,
  setLeadStatusInput,
  setLeadStatusResult,
  objectivesInput,
  objectivesResult,
  payrollRunsInput,
  payrollRunsResult,
  posDailyInput,
  posDailyResult,
  stockInput,
  stockResult,
  summaryListInput,
  summaryListResult,
  purchaseOrderInput,
  purchaseOrderInputFromConfirmation,
  purchaseOrderWriteInput,
  ingredientInputFromConfirmation,
  ingredientPreviewInput,
  ingredientWriteInput,
  confirmInput,
  productionPreviewInput,
  productionPreviewArgs,
  productionInputFromConfirmation,
  PRODUCTION_HOW_TO_READ,
  OPEN_PURCHASE_ORDERS_HOW_TO_READ,
  ADJUSTMENT_HOW_TO_READ,
  adjustmentInputFromConfirmation,
  adjustmentPreviewArgs,
  adjustmentPreviewInput,
  adjustmentWriteFromPreview,
  RECEIVE_HOW_TO_READ,
  openPurchaseOrdersInput,
  receiveInputFromConfirmation,
  receivePreviewArgs,
  receivePreviewInput,
  supplierListInput,
  RECIPE_COSTS_HOW_TO_READ,
  recipeCostsInput,
  recipeCostsQuery,
  RECIPE_DRAFT_HOW_TO_READ,
  recipeDraftCreate,
  recipeDraftCreateInput,
  recipeDraftListInput,
  updateExpenseInput,
  updateExpenseResult,
  updateExpenseSchema,
  updateIncomeInput,
  updateIncomeResult,
  updateIncomeSchema,
  updateLeadInput,
  updateLeadResult,
  updateLeadSchema,
  updateObjectiveInput,
  updateObjectiveResult,
  updateObjectiveSchema,
  updatePlanInput,
  updatePlanResult,
  updatePlanSchema,
  setPlanDriveLinkInput,
  setPlanDriveLinkResult,
  listMediaVersionsInput,
  listMediaVersionsResult,
  startMediaUploadInput,
  startMediaUploadResult,
  visitsInput,
  visitsResult,
  whoamiInput,
  whoamiResult,
  orgsListInput,
  orgsListResult,
  switchOrgInput,
  switchOrgResult,
  stampOrganization,
  taskSummaryInput,
  taskSummaryResult,
  taskListInput,
  taskListResult,
  taskInitiativeInput,
  taskInitiativeResult,
  taskWorkloadInput,
  taskWorkloadResult,
  completedStepsInput,
  completedStepsResult,
  createTaskInput,
  createTaskResult,
  updateTaskInput,
  updateTaskResult,
  updateTaskSchema,
  deleteTaskInput,
  deleteTaskResult,
  assignTaskInput,
  assignTaskResult,
  linkTaskObjectiveInput,
  linkTaskObjectiveResult,
  takeInitiativeInput,
  takeInitiativeResult,
  getTaskInput,
  getTaskResult,
  searchFootageInput,
  searchFootageResult,
  getFootageInput,
  getFootageResult,
  viewFootageScenesInput,
  viewFootageScenesResult,
  isMcpContentResult,
  listFootageBansInput,
  listFootageBansResult,
  listCatalogProductsInput,
  listCatalogProductsResult,
  getCatalogProductInput,
  getCatalogProductResult,
  viewCatalogProductPhotoInput,
  viewCatalogProductPhotoResult,
  viewCatalogLocationPhotosInput,
  viewCatalogLocationPhotosResult,
  viewCatalogTalentPhotosInput,
  viewCatalogTalentPhotosResult,
  listCatalogTalentsInput,
  listCatalogTalentsResult,
  previewProductFieldsInput,
  previewProductFieldsResult,
  applyProductFieldsResult,
  listCatalogLocationsInput,
  listCatalogLocationsResult,
  getCatalogLocationInput,
  getCatalogLocationResult,
  getCatalogStyleInput,
  getCatalogStyleResult,
  getCatalogPromptsInput,
  getCatalogPromptsResult,
  listCatalogReferencesInput,
  listCatalogReferencesResult,
  getCatalogReferenceInput,
  getCatalogReferenceResult,
  listCatalogShotJobsInput,
  listCatalogShotJobsResult,
  getCatalogShotJobInput,
  getCatalogShotJobResult,
  listIndustryTemplatesInput,
  listIndustryTemplatesResult,
  getCatalogSettingsInput,
  getCatalogSettingsResult,
  listCatalogTagsInput,
  listCatalogTagsResult,
  applyIndustryTemplateInput,
  applyIndustryTemplateResult,
  confirmFootageInput,
  upsertSceneBatchPreviewInput,
  previewSceneBatchResult,
  applySceneBatchResult,
  usageLogPreviewInput,
  previewUsageLogResult,
  applyUsageLogResult,
  moveFootagePreviewInput,
  previewMoveFootageResult,
  applyMoveFootageResult,
  banAddPreviewInput,
  previewBanAddResult,
  applyBanAddResult,
  clipUpsertPreviewInput,
  previewClipUpsertResult,
  applyClipUpsertResult,
  clipCreatePreviewInput,
  previewClipCreateResult,
  applyClipCreateResult,
  renderJobCreatePreviewInput,
  renderJobsListInput,
  previewRenderJobResult,
  renderStillsCreateInput,
  createStillsResult,
  renderStillsGetInput,
  getStillsResult,
  applyRenderJobResult,
  listRenderJobsResult,
  renderJobDraftInput,
  draftRenderJobResult,
  deleteFootagePreviewInput,
  previewDeleteFootageResult,
  applyDeleteFootageResult,
  restoreFootagePreviewInput,
  previewRestoreFootageResult,
  applyRestoreFootageResult,
  deleteCatalogMediaPreviewInput,
  previewDeleteCatalogMediaResult,
  applyDeleteCatalogMediaResult,
  restoreCatalogMediaPreviewInput,
  previewRestoreCatalogMediaResult,
  applyRestoreCatalogMediaResult,
  styleUpdatePreviewInput,
  referenceUpsertPreviewInput,
  shotlistUpsertPreviewInput,
  previewCatalogStyleUpdateResult,
  applyCatalogStyleUpdateResult,
  previewCatalogReferenceUpsertResult,
  applyCatalogReferenceUpsertResult,
  previewCatalogShotlistUpsertResult,
  applyCatalogShotlistUpsertResult,
  listClaimsInput,
  claimUpsertPreviewInput,
  claimApproveInput,
  listClaimsResult,
  previewClaimUpsertResult,
  applyClaimUpsertResult,
  approveClaimResult,
  taskStepsInput,
  taskStepsResult,
  createStepInput,
  createStepResult,
  updateStepResult,
  updateStepSchema,
  completeStepResult,
  completeStepSchema,
  deleteStepInput,
  deleteStepResult,
  createSubstepInput,
  createSubstepResult,
  listSubstepsInput,
  listSubstepsResult,
  addStepImageInput,
  addStepImageResult,
  draftReadInput,
  draftReadResult,
  deliveryAttachInput,
  deliveryAttachResult,
  ideasListInput,
  ideasListResult,
  mastersListInput,
  definitionsReadInput,
  definitionsReadResult,
  mastersListResult,
  treeReadInput,
  treeReadResult,
  masterCreateInput,
  masterCreateResult,
  masterCatalogSetInput,
  masterCatalogSetResult,
  bigThoughtAddInput,
  bigThoughtAddResult,
  bigThoughtLockInput,
  bigThoughtLockResult,
  territoryAddInput,
  territoryAddResult,
  territoryLockInput,
  territoryLockResult,
  angleAddInput,
  angleAddResult,
  angleLockInput,
  angleLockResult,
  ideaAddInput,
  ideaAddResult,
  masterUpdateInput,
  masterUpdateResult,
  bigThoughtUpdateInput,
  bigThoughtUpdateResult,
  territoryUpdateInput,
  territoryUpdateResult,
  angleUpdateInput,
  angleUpdateResult,
  ideaUpdateInput,
  ideaUpdateResult,
  ideaLockInput,
  ideaLockResult,
  pillarsRecommendInput,
  pillarsRecommendResult,
  pillarSetInput,
  pillarSetResult,
  pillarRemoveInput,
  pillarRemoveResult,
  chainReadInput,
  chainReadResult,
  executionCheckInput,
  executionCheckResult,
  planSaveInput,
  planSaveResult,
  planDirectInput,
  planDirectResult,
  habitsListInput,
  habitsListResult,
  habitCheckInput,
  habitCheckResult,
  aiEmployeeListInput,
  aiEmployeeNameInput,
  aiEmployeeRunsInput,
  aiEmployeeReportInput,
  aiEmployeeCommandInput,
  aiEmployeeChatInput,
  aiEmployeeBriefGetInput,
  aiEmployeeBriefUpdateInput,
  productKnowledgeListInput,
  aiEmployeeRoutineUpsertInput,
  aiEmployeeScheduleUpdateInput,
} from "../tools";
import { playbookGetInput, playbookGetResult } from "../tools/playbook/playbookGet";
import { getRenderJobResult, renderJobsGetInput } from "../tools/render/jobGet";
import { stripFootageScenesInput, stripFootageScenesResult } from "../tools/footage/strip";
import type { ToolCallOutcome } from "../db/toolGate";
import { filterTools, isToolVisible } from "./filterTools";
import { MCP_SERVER_INSTRUCTIONS } from "./instructions";
import type { McpToolName } from "./registry";
import {
  applyShotlistDefaults,
  catalogPresetPhotoLookup,
  catalogShotFotoLookup,
  checkShotlistShots,
  loadAndFillShotFotos,
  normalizeShotlistDocument,
  SHOT_PRESET_UNKNOWN_NEXT_STEP,
  SHOTLIST_CHECK_NEXT_STEP,
} from "../tools/catalog/shotlistShots";

export type McpReadDeps = {
  listContentPlans: (ctx: McpAuthContext) => Promise<ContentPlanRow[]>;
  listContentCalendar: (ctx: McpAuthContext, month: string | null) => Promise<ContentPlanRow[]>;
  listContentCatalog: (ctx: McpAuthContext) => Promise<ContentCatalogRow[]>;
  listContentPillarBalance: ListPillarBalance;
  setContentPlanPillar: (ctx: McpAuthContext, input: { id: string; contentPillarId: string }) => Promise<PlanPillarSet>;
  listOkrCycles: (ctx: McpAuthContext) => Promise<OkrCycleRow[]>;
  listOkrObjectives: (ctx: McpAuthContext, cycleId: string | null) => Promise<OkrObjectiveListRow[]>;
  listOkrDepartments: (ctx: McpAuthContext) => Promise<OkrDepartmentRow[]>;
  listCrmLeads: (ctx: McpAuthContext, status: string | null) => Promise<CrmLeadRow[]>;
  listInboxConversations: (ctx: McpAuthContext, query: InboxConversationsQuery) => Promise<InboxConversationRow[]>;
  listInboxMessages: (ctx: McpAuthContext, query: InboxMessagesQuery) => Promise<InboxMessageRow[]>;
  readInboxSummary: (ctx: McpAuthContext, query: InboxSummaryQuery) => Promise<InboxSummaryRow[]>;
  /** Optional: click-to-WhatsApp ads with buyers for inbox.summary. */
  readInboxCtwaAds?: (ctx: McpAuthContext, query: InboxSummaryQuery) => Promise<InboxCtwaAdRow[]>;
  readSocialComments: (ctx: McpAuthContext, query: CommentsQuery) => Promise<CommentsSource>;
  readLinkedInPerformance: (
    ctx: McpAuthContext,
    query: import("../tools/linkedin/performanceQuery").LinkedInPerformanceQuery,
  ) => Promise<import("../tools/linkedin/performanceQuery").LinkedInPerformanceSource>;
  listAdsAccounts: (ctx: McpAuthContext) => Promise<AdsAccountRow[]>;
  listAdsPerformance: (
    ctx: McpAuthContext,
    query: import("../tools/ads/performanceSummary").AdsPerformanceQuery,
  ) => Promise<import("../tools/ads/performanceSummary").AdsPerformanceSummary>;
  listAdsBreakdown: (
    ctx: McpAuthContext,
    query: import("../tools/ads/performanceBreakdown").AdsBreakdownQuery,
  ) => Promise<import("../tools/ads/performanceBreakdown").AdsBreakdown>;
  listAdsAudience: (
    ctx: McpAuthContext,
    query: import("../tools/ads/audienceList").AdsAudienceQuery,
  ) => Promise<import("../tools/ads/audienceList").AdsAudience>;
  listAdsSegments: (
    ctx: McpAuthContext,
    query: import("../tools/ads/performanceSegments").AdsSegmentsQuery,
  ) => Promise<import("../tools/ads/performanceSegments").AdsSegments>;
  listIncomeTransactions: (ctx: McpAuthContext, month: string | null) => Promise<IncomeRow[]>;
  listExpenses: (ctx: McpAuthContext, month: string | null) => Promise<ExpenseRow[]>;
  listEmployees: (ctx: McpAuthContext) => Promise<EmployeeRow[]>;
  listPayrollRuns: (ctx: McpAuthContext, month: string | null) => Promise<PayrollRunRow[]>;
  listCustomerVisits: (ctx: McpAuthContext, month: string | null) => Promise<VisitRow[]>;
  listPosDailySales: (ctx: McpAuthContext, month: string | null) => Promise<PosDailySalesRow[]>;
  listKolCampaigns: (ctx: McpAuthContext) => Promise<KolCampaignRow[]>;
  listKolProfiles: (ctx: McpAuthContext) => Promise<KolProfileRow[]>;
  listInventoryStock: (ctx: McpAuthContext) => Promise<StockRow[]>;
  listInventorySummary: (
    ctx: McpAuthContext,
    query: import("../tools/inventory/summaryList").InventorySummaryQuery,
  ) => Promise<import("../db/inventorySummary").InventorySummary>;
  createRecipeDraft: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/recipeDrafts").RecipeDraftCreate,
  ) => Promise<Record<string, unknown>>;
  listRecipeDrafts: (ctx: McpAuthContext, status: string | null) => Promise<Record<string, unknown>>;
  listRecipeCosts: (
    ctx: McpAuthContext,
    query: import("../tools/inventory/recipeCosts").RecipeCostsQuery,
  ) => Promise<Record<string, unknown>>;
  listCatalogSuppliers: (
    ctx: McpAuthContext,
    search: string | null,
  ) => Promise<import("../tools/inventory/supplierList").SupplierRow[]>;
  previewInventoryPurchaseOrder: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/purchaseOrderCreate").InventoryPurchaseOrderInput,
  ) => Promise<import("../db/inventoryPurchaseOrder").InventoryPurchaseOrderPreview>;
  createInventoryPurchaseOrder: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/purchaseOrderCreate").InventoryPurchaseOrderInput,
    confirmId: string,
  ) => Promise<import("../db/inventoryPurchaseOrder").InventoryPurchaseOrder>;
  writeInventoryIngredient: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/ingredientCreate").IngredientWriteInput,
    confirmId: string | null,
  ) => Promise<import("../db/inventoryIngredient").IngredientWriteResult>;
  listOpenPurchaseOrders: (
    ctx: McpAuthContext,
    outletId: string | null,
  ) => Promise<Record<string, unknown>>;
  previewReceivePurchaseOrder: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/purchaseOrderReceive").ReceivePreviewInput,
  ) => Promise<Record<string, unknown>>;
  receivePurchaseOrder: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/purchaseOrderReceive").ReceiveWriteInput,
    confirmId: string,
  ) => Promise<Record<string, unknown>>;
  previewStockAdjustment: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/adjustmentCreate").AdjustmentPreviewInput,
  ) => Promise<Record<string, unknown>>;
  createStockAdjustment: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/adjustmentCreate").AdjustmentWriteInput,
    confirmId: string,
  ) => Promise<Record<string, unknown>>;
  previewIngredientProduction: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/productionCreate").ProductionPreviewInput,
  ) => Promise<Record<string, unknown>>;
  createIngredientProduction: (
    ctx: McpAuthContext,
    input: import("../tools/inventory/productionCreate").ProductionWriteInput,
    confirmId: string,
  ) => Promise<Record<string, unknown>>;
  signInventoryConfirmation: (
    ctx: McpAuthContext,
    tool: import("../tools/inventory/confirmation").ConfirmableTool,
    payload: Record<string, unknown>,
  ) => Promise<import("../tools/inventory/confirmation").SignedConfirmation>;
  verifyInventoryConfirmation: (
    ctx: McpAuthContext,
    tool: import("../tools/inventory/confirmation").ConfirmableTool,
    token: string,
  ) => Promise<import("../tools/inventory/confirmation").VerifiedConfirmation>;
  signContentConfirmation: (
    ctx: McpAuthContext,
    tool: import("../tools/content/contentConfirmation").ContentConfirmableTool,
    payload: Record<string, unknown>,
  ) => Promise<import("../tools/content/contentConfirmation").SignedContentConfirmation>;
  verifyContentConfirmation: (
    ctx: McpAuthContext,
    tool: import("../tools/content/contentConfirmation").ContentConfirmableTool,
    token: string,
  ) => Promise<import("../tools/content/contentConfirmation").VerifiedContentConfirmation>;
  createContentPlan: (
    ctx: McpAuthContext,
    input: { title: string; postDate: string | null; brief: string | null },
  ) => Promise<ContentPlanRow>;
  createContentBrief: (ctx: McpAuthContext, input: ContentBriefWrite) => Promise<ContentBriefRecord>;
  createContentBriefConfirmed: (
    ctx: McpAuthContext,
    input: ContentBriefWrite,
    shotlist: Record<string, unknown> | null,
    confirmId: string,
  ) => Promise<ContentBriefCreated>;
  getContentBrief: (ctx: McpAuthContext, id: string) => Promise<ContentBriefDetail>;
  readContentBriefForUpdate: (
    ctx: McpAuthContext,
    planId: string,
  ) => Promise<import("../tools/content/briefsUpdate").BriefEditState>;
  confirmContentBrief: (
    ctx: McpAuthContext,
    write: import("../tools/content/briefsUpdate").BriefUpdateWrite,
    confirmId: string,
  ) => Promise<{ id: string; version_no: number; status: string | null; approved: boolean }>;
  listBriefVoiceClips: (
    ctx: McpAuthContext,
    planId: string,
  ) => Promise<import("../tools/content/briefsVoiceList").BriefVoiceListResult>;
  getBriefVoiceClip: (
    ctx: McpAuthContext,
    input: import("../tools/content/briefsVoiceGet").GetBriefVoiceInput,
  ) => Promise<import("../tools/content/briefsVoiceGet").BriefVoiceGetResult>;
  generateBriefVoiceClip: (
    ctx: McpAuthContext,
    input: import("../tools/content/briefsVoiceGenerate").GenerateBriefVoiceInput,
  ) => Promise<import("../tools/content/briefsVoiceGenerate").GenerateBriefVoiceResult>;
  listLeadMagnetDrafts: (ctx: McpAuthContext, campaignId: string | null) => Promise<LeadMagnetDraft[]>;
  attachLeadMagnetDelivery: (
    ctx: McpAuthContext,
    input: { campaignId: string; fileUrl: string },
  ) => Promise<LeadMagnetDeliveryResult>;
  listThinkingMasters: (ctx: McpAuthContext) => Promise<ThinkingMasterRow[]>;
  readThinkingTree: (ctx: McpAuthContext, masterThoughtId: string) => Promise<ThinkingTree>;
  readThinkingDefinitions: (ctx: McpAuthContext, input: DefinitionsRead) => Promise<DefinitionsReadResult>;
  createThinkingMaster: (ctx: McpAuthContext, input: MasterCreateWrite) => Promise<ThinkingWriteResult>;
  addThinkingBigThought: (ctx: McpAuthContext, input: BigThoughtAddWrite) => Promise<ThinkingWriteResult>;
  setThinkingMasterCatalog: (ctx: McpAuthContext, input: MasterCatalogWrite) => Promise<ThinkingWriteResult>;
  lockThinkingBigThoughts: (ctx: McpAuthContext, input: BigThoughtLockWrite) => Promise<ThinkingWriteResult>;
  addThinkingTerritory: (ctx: McpAuthContext, input: TerritoryAddWrite) => Promise<ThinkingWriteResult>;
  lockThinkingTerritories: (ctx: McpAuthContext, input: TerritoryLockWrite) => Promise<ThinkingWriteResult>;
  addThinkingAngle: (ctx: McpAuthContext, input: AngleAddWrite) => Promise<ThinkingWriteResult>;
  lockThinkingAngles: (ctx: McpAuthContext, input: AngleLockWrite) => Promise<ThinkingWriteResult>;
  addThinkingIdea: (ctx: McpAuthContext, input: IdeaAddWrite) => Promise<ThinkingWriteResult>;
  lockThinkingIdeas: (ctx: McpAuthContext, input: IdeaLockWrite) => Promise<ThinkingWriteResult>;
  updateThinkingMaster: (ctx: McpAuthContext, input: MasterUpdateWrite) => Promise<ThinkingWriteResult>;
  updateThinkingBigThought: (ctx: McpAuthContext, input: BigThoughtUpdateWrite) => Promise<ThinkingWriteResult>;
  updateThinkingTerritory: (ctx: McpAuthContext, input: TerritoryUpdateWrite) => Promise<ThinkingWriteResult>;
  updateThinkingAngle: (ctx: McpAuthContext, input: AngleUpdateWrite) => Promise<ThinkingWriteResult>;
  updateThinkingIdea: (ctx: McpAuthContext, input: IdeaUpdateWrite) => Promise<ThinkingWriteResult>;
  recommendThinkingPillars: (ctx: McpAuthContext, input: PillarsRecommendRead) => Promise<PillarsRecommendResult>;
  setThinkingPillar: (ctx: McpAuthContext, input: PillarSetWrite) => Promise<PillarWriteResult>;
  removeThinkingPillar: (ctx: McpAuthContext, input: PillarRemoveWrite) => Promise<PillarWriteResult>;
  listThinkingIdeas: (ctx: McpAuthContext) => Promise<ThinkingIdeaRow[]>;
  readThinkingChain: (ctx: McpAuthContext, ideaId: string) => Promise<ThinkingChain>;
  checkThinkingExecution: (
    ctx: McpAuthContext,
    input: { ideaId: string; contentPillarId: string; script: ThinkingScriptDraft },
  ) => Promise<ThinkingCheckResult>;
  saveThinkingPlan: (ctx: McpAuthContext, input: ThinkingPlanSaveInput) => Promise<ThinkingPlanResult>;
  saveThinkingPlanDirect: (ctx: McpAuthContext, input: ThinkingPlanDirectInput) => Promise<ThinkingPlanResult>;
  updateContentPlan: (
    ctx: McpAuthContext,
    input: { id: string; title: string | null; postDate: string | null; brief: string | null; baseVersion: number | null },
  ) => Promise<ContentPlanRow>;
  setContentPlanDriveLink: (
    ctx: McpAuthContext,
    input: import("../tools/content/planDriveLink").SetPlanDriveLinkInput,
  ) => Promise<import("../tools/content/planDriveLink").SetPlanDriveLinkResult>;
  startMediaUpload: import("../tools/content/mediaUpload").StartMediaUpload;
  listMediaVersions: import("../tools/content/mediaUpload").ListMediaVersions;
  createCompanyObjective: (
    ctx: McpAuthContext,
    input: { cycleId: string; title: string; whyImportant: string | null; status: string | null },
  ) => Promise<OkrObjectiveRow>;
  updateObjective: (
    ctx: McpAuthContext,
    input: { id: string; level: "company" | "department" | "individual"; title: string | null; status: string | null },
  ) => Promise<OkrObjectiveRow>;
  createDepartmentObjective: (
    ctx: McpAuthContext,
    input: {
      companyObjectiveId: string;
      departmentId: string;
      title: string;
      description: string | null;
      status: string | null;
    },
  ) => Promise<DepartmentObjectiveRecord>;
  createIndividualObjective: (
    ctx: McpAuthContext,
    input: {
      departmentObjectiveId: string;
      title: string;
      description: string | null;
      status: string | null;
      employeeId: string | null;
    },
  ) => Promise<IndividualObjectiveRecord>;
  createLead: (
    ctx: McpAuthContext,
    input: {
      client: string;
      title: string;
      category: string;
      source: string | null;
      fuPriority: string | null;
      status: string | null;
    },
  ) => Promise<CrmLeadRow>;
  updateLead: (
    ctx: McpAuthContext,
    input: {
      id: string;
      client: string | null;
      title: string | null;
      category: string | null;
      source: string | null;
      fuPriority: string | null;
    },
  ) => Promise<CrmLeadRow>;
  scheduleContentPlan: (ctx: McpAuthContext, id: string) => Promise<SchedulePlanResult>;
  setLeadStatus: (ctx: McpAuthContext, input: { id: string; status: string }) => Promise<CrmLeadRow>;
  createIncomeTransaction: (
    ctx: McpAuthContext,
    input: {
      transactionDate: string;
      amount: number;
      customerName: string | null;
      paymentMethod: string | null;
      description: string | null;
    },
  ) => Promise<IncomeRecord>;
  updateIncomeTransaction: (
    ctx: McpAuthContext,
    input: {
      id: string;
      transactionDate: string | null;
      amount: number | null;
      customerName: string | null;
      paymentMethod: string | null;
      description: string | null;
    },
  ) => Promise<IncomeRecord>;
  createExpenseRecord: (
    ctx: McpAuthContext,
    input: {
      expenseName: string;
      amount: number;
      createDate: string;
      expenseType: string;
      category: string;
      description: string | null;
    },
  ) => Promise<ExpenseRecord>;
  updateExpenseRecord: (
    ctx: McpAuthContext,
    input: {
      id: string;
      expenseName: string | null;
      amount: number | null;
      createDate: string | null;
      expenseType: string | null;
      category: string | null;
      description: string | null;
    },
  ) => Promise<ExpenseRecord>;
  listTaskSummary: (ctx: McpAuthContext, month: string | null) => Promise<TaskSummary>;
  listTasks: (ctx: McpAuthContext, status: string | null, month: string | null) => Promise<TaskListRow[]>;
  listTaskInitiative: (ctx: McpAuthContext) => Promise<InitiativeRow[]>;
  listTaskWorkload: (ctx: McpAuthContext, timeframe: string | null) => Promise<WorkloadRow[]>;
  listCompletedSteps: (ctx: McpAuthContext, month: string | null) => Promise<CompletedStepRow[]>;
  createTask: (ctx: McpAuthContext, input: CreateTaskInput) => Promise<TaskRecord>;
  updateTask: (ctx: McpAuthContext, input: UpdateTaskInput) => Promise<TaskRecord>;
  deleteTask: (ctx: McpAuthContext, id: string) => Promise<{ id: string }>;
  assignTask: (ctx: McpAuthContext, input: AssignTaskInput) => Promise<AssignTaskResult>;
  linkTaskObjective: (
    ctx: McpAuthContext,
    input: { taskId: string; individualObjectiveId: string },
  ) => Promise<TaskObjectiveLink>;
  takeTaskInitiative: (ctx: McpAuthContext, input: TakeInitiativeInput) => Promise<TakeInitiativeResult>;
  getTask: (ctx: McpAuthContext, taskId: string) => Promise<TaskDetail>;
  searchFootage: (ctx: McpAuthContext, input: FootageSearchFilters) => Promise<FootageSearchResult>;
  getFootage: (ctx: McpAuthContext, fileKey: string) => Promise<FootageClip>;
  getFootageThumb: (ctx: McpAuthContext, storagePath: string) => Promise<Uint8Array>;
  getFootageStrip?: (ctx: McpAuthContext, storagePath: string) => Promise<Uint8Array>;
  listFootageBans: (ctx: McpAuthContext) => Promise<FootageBansResult>;
  listCatalogProducts: (ctx: McpAuthContext) => Promise<import("../db/catalog").CatalogProductList>;
  getCatalogProduct: (
    ctx: McpAuthContext,
    address: import("../db/catalog").CatalogAddress,
  ) => Promise<import("../db/catalog").CatalogProduct>;
  getCatalogProductPhotos: (
    ctx: McpAuthContext,
    address: import("../db/catalog").CatalogAddress,
  ) => Promise<import("../db/catalog").CatalogPhotoSet>;
  getCatalogLocationPhotos: (
    ctx: McpAuthContext,
    address: import("../db/catalog").CatalogAddress,
  ) => Promise<import("../db/catalog").CatalogPhotoSet>;
  listCatalogTalents: (ctx: McpAuthContext) => Promise<import("../db/catalog").CatalogTalentList>;
  getCatalogTalentPhotos: (
    ctx: McpAuthContext,
    address: import("../db/catalog").CatalogAddress,
  ) => Promise<import("../db/catalog").CatalogPhotoSet>;
  getCatalogPhoto: (ctx: McpAuthContext, bucket: string, path: string) => Promise<Uint8Array>;
  loadProductFieldContext: (
    ctx: McpAuthContext,
    address: { id?: string; name?: string },
  ) => Promise<import("../tools/catalog/productFields").ProductFieldContext>;
  applyCatalogProductFields: (
    ctx: McpAuthContext,
    write: { menuId: string; fields: { key: string; body: string }[] },
    confirmId: string,
  ) => Promise<{ saved: boolean; id: string }>;
  listCatalogLocations: (ctx: McpAuthContext) => Promise<import("../db/catalog").CatalogLocationList>;
  getCatalogLocation: (
    ctx: McpAuthContext,
    address: import("../db/catalog").CatalogAddress,
  ) => Promise<import("../db/catalog").CatalogLocation>;
  getCatalogStyle: (ctx: McpAuthContext) => Promise<import("../db/catalog").CatalogTextBlocks>;
  getClaimWords?: (ctx: McpAuthContext) => Promise<{ industry: string | null; claim_words: string[] }>;
  getCatalogPrompts: (ctx: McpAuthContext) => Promise<import("../db/catalog").CatalogTextBlocks>;
  listCatalogReferences: (ctx: McpAuthContext) => Promise<import("../db/catalog").CatalogReferenceList>;
  getCatalogReference: (ctx: McpAuthContext, id: string) => Promise<Record<string, unknown>>;
  listCatalogShotJobs: (ctx: McpAuthContext) => Promise<import("../db/catalog").CatalogShotJobList>;
  getCatalogShotJob: (ctx: McpAuthContext, id: string) => Promise<Record<string, unknown>>;
  listIndustryTemplates: (ctx: McpAuthContext) => Promise<unknown>;
  getCatalogSettings: (ctx: McpAuthContext) => Promise<unknown>;
  applyIndustryTemplate: (ctx: McpAuthContext, code: string) => Promise<unknown>;
  listCatalogClaims: (
    ctx: McpAuthContext,
    filter: import("../db/claims").ClaimListFilter,
  ) => Promise<import("../db/claims").ClaimList>;
  previewCatalogClaimUpsert: (
    ctx: McpAuthContext,
    input: import("../db/claims").ClaimUpsertInput,
  ) => Promise<import("../db/claims").ClaimUpsertPreview>;
  applyCatalogClaimUpsert: (ctx: McpAuthContext, previewId: string) => Promise<import("../db/claims").ClaimUpsertSaved>;
  logCatalogClaimUses: (ctx: McpAuthContext, input: import("../db/claims").ClaimUseInput) => Promise<unknown>;
  setThinkingClaimLinks: (
    ctx: McpAuthContext,
    input: { target: "angle" | "master"; target_id: string; codes: string[] },
  ) => Promise<{ claims: import("../db/claims").ThinkingClaim[]; unknown_codes: string[] }>;
  thinkingChainClaims: (
    ctx: McpAuthContext,
    input: { idea_id?: string; execution_id?: string },
  ) => Promise<{ idea_id: string; angle_id: string; master_thought_id: string | null; claims: import("../db/claims").ThinkingClaim[] }>;
  approveCatalogClaim: (
    ctx: McpAuthContext,
    input: import("../db/claims").ClaimApproveInput,
  ) => Promise<import("../db/claims").ClaimApproveSaved>;
  previewFootageSceneBatch: (
    ctx: McpAuthContext,
    input: FootageSceneBatchInput,
  ) => Promise<FootageSceneBatchPreview>;
  applyFootageSceneBatch: (ctx: McpAuthContext, previewId: string) => Promise<FootageSceneBatchSaved>;
  previewFootageUsage: (ctx: McpAuthContext, input: FootageUsageInput) => Promise<FootageUsagePreview>;
  applyFootageUsage: (ctx: McpAuthContext, previewId: string) => Promise<FootageUsageSaved>;
  previewFootageMove: (ctx: McpAuthContext, input: FootageMoveInput) => Promise<FootageMovePreview>;
  applyFootageMove: (ctx: McpAuthContext, previewId: string) => Promise<FootageMoveSaved>;
  previewFootageBan: (ctx: McpAuthContext, input: FootageBanInput) => Promise<FootageBanPreview>;
  applyFootageBan: (ctx: McpAuthContext, previewId: string) => Promise<FootageBanSaved>;
  previewFootageClip: (ctx: McpAuthContext, input: FootageClipUpsertInput) => Promise<FootageClipUpsertPreview>;
  applyFootageClip: (ctx: McpAuthContext, previewId: string) => Promise<FootageClipUpsertSaved>;
  previewFootageClipCreate: (ctx: McpAuthContext, input: FootageClipCreateInput) => Promise<FootageClipCreatePreview>;
  applyFootageClipCreate: (ctx: McpAuthContext, previewId: string) => Promise<FootageClipCreateSaved>;
  previewRenderJob: (ctx: McpAuthContext, input: { plan_id: string | null; title: string; spec: unknown }) => Promise<RenderJobPreview>;
  applyRenderJob: (ctx: McpAuthContext, previewId: string) => Promise<RenderJobSaved>;
  listRenderJobs: (ctx: McpAuthContext, limit: number) => Promise<RenderJobsList>;
  getRenderJob?: (ctx: McpAuthContext, input: { job_id: string | null; plan_id: string | null }) => Promise<RenderJobDetail>;
  getRenderPlanStatus?: (ctx: McpAuthContext, planId: string) => Promise<RenderPlanStatus | null>;
  /** The organization's Agent: version and person-model readiness (text behind a person). */
  getAgentMatting?: (ctx: McpAuthContext) => Promise<{ agent_version: string | null; models_ready: boolean } | null>;
  saveRenderDraft?: (
    ctx: McpAuthContext,
    input: { title: string; plan_id: string | null; spec: unknown },
  ) => Promise<RenderDraftSaved>;
  getRenderDraft?: (ctx: McpAuthContext, draftId: string) => Promise<RenderDraftRow>;
  downloadRenderStill?: (ctx: McpAuthContext, storagePath: string) => Promise<Uint8Array>;
  updateRenderDraft?: (
    ctx: McpAuthContext,
    draftId: string,
    input: { title: string; plan_id: string | null; spec: unknown },
  ) => Promise<RenderDraftSaved>;
  previewFootageDelete: (ctx: McpAuthContext, input: FootageDeleteInput) => Promise<FootageDeletePreview>;
  applyFootageDelete: (ctx: McpAuthContext, previewId: string) => Promise<FootageDeleteSaved>;
  previewFootageRestore: (ctx: McpAuthContext, input: FootageRestoreInput) => Promise<FootageRestorePreview>;
  applyFootageRestore: (ctx: McpAuthContext, previewId: string) => Promise<FootageRestoreSaved>;
  previewCatalogMediaDelete: (ctx: McpAuthContext, input: CatalogMediaDeleteInput) => Promise<CatalogMediaDeletePreview>;
  applyCatalogMediaDelete: (ctx: McpAuthContext, previewId: string) => Promise<CatalogMediaDeleteSaved>;
  previewCatalogMediaRestore: (ctx: McpAuthContext, input: CatalogMediaRestoreInput) => Promise<CatalogMediaRestorePreview>;
  applyCatalogMediaRestore: (ctx: McpAuthContext, previewId: string) => Promise<CatalogMediaRestoreSaved>;
  previewCatalogStyleUpdate: (ctx: McpAuthContext, input: CatalogStyleUpdateInput) => Promise<CatalogStyleUpdatePreview>;
  applyCatalogStyleUpdate: (ctx: McpAuthContext, previewId: string) => Promise<CatalogStyleUpdateSaved>;
  previewCatalogReferenceUpsert: (ctx: McpAuthContext, input: CatalogDocumentUpsertInput) => Promise<CatalogReferenceUpsertPreview>;
  applyCatalogReferenceUpsert: (ctx: McpAuthContext, previewId: string) => Promise<CatalogReferenceUpsertSaved>;
  previewCatalogShotJobUpsert: (ctx: McpAuthContext, input: CatalogDocumentUpsertInput) => Promise<CatalogShotJobUpsertPreview>;
  applyCatalogShotJobUpsert: (ctx: McpAuthContext, previewId: string) => Promise<CatalogShotJobUpsertSaved>;
  signFootageConfirmation: (
    ctx: McpAuthContext,
    tool: import("../tools/footage/confirmation").FootageConfirmableTool,
    previewId: string,
    expiresAt: string,
  ) => Promise<import("../tools/footage/confirmation").SignedFootageConfirmation>;
  verifyFootageConfirmation: (
    ctx: McpAuthContext,
    tool: import("../tools/footage/confirmation").FootageConfirmableTool,
    token: string,
  ) => Promise<import("../tools/footage/confirmation").VerifiedFootageConfirmation>;
  listTaskSteps: (ctx: McpAuthContext, taskId: string) => Promise<TaskStepRow[]>;
  createTaskStep: (
    ctx: McpAuthContext,
    input: { taskId: string; title: string; description: string | null },
  ) => Promise<TaskStepRecord>;
  updateTaskStep: (
    ctx: McpAuthContext,
    input: { id: string; title: string; description: string | null },
  ) => Promise<TaskStepRecord>;
  setTaskStepCompleted: (
    ctx: McpAuthContext,
    input: { id: string; completed: boolean },
  ) => Promise<TaskStepCompletionRecord>;
  deleteTaskStep: (ctx: McpAuthContext, id: string) => Promise<{ id: string }>;
  listTaskSubsteps: (ctx: McpAuthContext, stepId: string) => Promise<TaskSubstepRow[]>;
  createTaskSubstep: (ctx: McpAuthContext, input: { stepId: string; title: string }) => Promise<TaskSubstepRecord>;
  attachTaskStepImage: (ctx: McpAuthContext, input: { stepId: string; imageUrl: string }) => Promise<TaskStepImageRecord>;
  listHabits: (ctx: McpAuthContext, date: string | null) => Promise<HabitDayRow[]>;
  checkHabit: (ctx: McpAuthContext, input: HabitCheckInput) => Promise<HabitCheckResult>;
  listAiEmployees: (ctx: McpAuthContext) => Promise<import("../db/aiEmployee").AiEmployeeListItem[]>;
  aiEmployeeStatus: (ctx: McpAuthContext, employeeName: string) => Promise<unknown>;
  aiEmployeeRuns: (ctx: McpAuthContext, employeeName: string, limit: number | null) => Promise<unknown>;
  aiEmployeeReport: (ctx: McpAuthContext, employeeName: string, period: string) => Promise<unknown>;
  aiEmployeeQueueList: (ctx: McpAuthContext, employeeName: string) => Promise<unknown>;
  aiEmployeeCommand: (
    ctx: McpAuthContext,
    input: { employeeName: string; instruction: string; dryRun: boolean | null },
  ) => Promise<unknown>;
  aiEmployeeChat: (
    ctx: McpAuthContext,
    input: { employeeName: string; message: string },
  ) => Promise<unknown>;
  aiEmployeeScheduleUpdate: (
    ctx: McpAuthContext,
    input: {
      employeeName: string;
      sopCode: string;
      weekday: number;
      startLocal: string;
      dueLocal: string;
      isActive: boolean;
    },
  ) => Promise<unknown>;
  aiEmployeeRoutinesList: (ctx: McpAuthContext, employeeName: string) => Promise<unknown>;
  aiEmployeeRoutineUpsert: (
    ctx: McpAuthContext,
    input: {
      employeeName: string;
      actionCode: string;
      cadence: string;
      weekday: number | null;
      weekdays?: number[] | null;
      timeLocal: string;
      isActive: boolean;
    },
  ) => Promise<unknown>;
  aiEmployeeBriefGet: (ctx: McpAuthContext, employeeName: string) => Promise<unknown>;
  aiEmployeeBriefUpdate: (
    ctx: McpAuthContext,
    employeeName: string,
    brief: {
      serviceIds: string[];
      audience: string;
      personaIds: string[];
      voice: string;
      requiredNotes: string;
      forbiddenNotes: string;
      pillarIds: string[];
      productKnowledgeIds: string[];
      angleIds?: string[];
      repeatVoices?: string[];
    },
  ) => Promise<unknown>;
  listProductKnowledge: (
    ctx: McpAuthContext,
    input: { serviceId: string | null; subServiceId: string | null; search: string | null; limit: number | null },
  ) => Promise<unknown>;
  switchOrganization: (ctx: McpAuthContext, organizationId: string) => Promise<void>;
};

type HandlerDeps = McpReadDeps & {
  loadContext: (claims: AccessClaims) => Promise<McpAuthContext>;
  takeToolSlot: (ctx: McpAuthContext) => Promise<{ allowed: boolean; recordDenial: boolean }>;
  recordToolCall: (ctx: McpAuthContext, toolName: string, outcome: ToolCallOutcome) => Promise<void>;
};

type ToolArgs = Record<string, unknown>;

const CONFIRM_NEXT_STEP =
  "Nothing is saved yet. Show every field of this summary to the user, including category_display, and ask them to confirm this one write. "
  + "Call the create tool with this confirm_token only after they clearly say yes to this summary. "
  + "One yes confirms one write: do not save a second write (for example a purchase order) on the same yes; preview it and ask again.";

/** Footage facts for render checks: null only when the catalog has no such file_key; other failures are thrown. */
/** Claim check for a brief write: a warning list, never a reason for the write to fail. */
function createBriefTextParts(data: {
  sequences: Array<{ shots: Array<{ vo?: string; element?: string }> }>;
  voice_over?: string;
  caption?: string;
}): BriefTextPart[] {
  return briefTextParts({
    rows: data.sequences.flatMap((sq) => sq.shots).map((shot) => ({ vo: shot.vo, element: shot.element })),
    voiceOver: data.voice_over,
    caption: data.caption,
  });
}

async function safeClaimCheck(ctx: McpAuthContext, parts: BriefTextPart[], deps: HandlerDeps) {
  if (!parts.length) return null;
  try {
    return await checkBriefClaims(ctx, parts, {
      listCatalogClaims: async (c) => (await deps.listCatalogClaims(c, {})) as { claims: RegistryClaim[] },
      listCatalogProducts: deps.listCatalogProducts,
      getCatalogProduct: deps.getCatalogProduct,
      listProductKnowledge: deps.listProductKnowledge,
      getClaimWords: deps.getClaimWords,
      getCatalogStyle: async (c) => (await deps.getCatalogStyle(c)) as Record<string, string | null | undefined>,
    });
  } catch {
    return null;
  }
}

type ThinkingScriptLike = {
  caption?: string;
  scenes?: Array<{ lines?: Array<{ narration?: string; shots?: Array<{ prompt?: string }> }> }>;
};

/** A Thinking Lab script: narration lines, caption, and each shot prompt as a visual part. */
export function thinkingScriptParts(script: ThinkingScriptLike | undefined | null): BriefTextPart[] {
  if (!script || !Array.isArray(script.scenes)) return [];
  const parts: BriefTextPart[] = [];
  script.scenes.forEach((scene, si) =>
    (scene.lines ?? []).forEach((line, li) => {
      if (line.narration?.trim()) parts.push({ where: `adegan ${si + 1} baris ${li + 1}`, text: line.narration });
      (line.shots ?? []).forEach((shot, hi) => {
        if (shot.prompt?.trim()) parts.push({ where: `adegan ${si + 1} baris ${li + 1} shot ${hi + 1} (visual)`, text: shot.prompt, visual: true });
      });
    }),
  );
  if (script.caption?.trim()) parts.push({ where: "caption", text: script.caption });
  return parts;
}

/** Screen text of a render spec: each label or hook on its own, all subtitles together. */
export function renderTextParts(spec: unknown): BriefTextPart[] {
  const texts = (spec as { texts?: Array<{ text?: unknown; start?: unknown; style?: unknown }> } | null)?.texts;
  if (!Array.isArray(texts)) return [];
  const parts: BriefTextPart[] = [];
  const subs: string[] = [];
  for (const t of texts) {
    const text = typeof t.text === "string" ? t.text.trim() : "";
    if (!text) continue;
    const style = typeof t.style === "string" ? t.style : "sub";
    if (style === "sub") subs.push(text);
    else parts.push({ where: `teks layar ${style}${typeof t.start === "number" ? ` ${t.start}s` : ""}`, text });
  }
  if (subs.length) parts.push({ where: "subtitle", text: subs.join("\n") });
  return parts;
}

/** Jejak pemakaian: remember which Daftar Klaim claims a saved content uses. Never fails the save. */
async function logClaimUses(
  ctx: McpAuthContext,
  deps: HandlerDeps,
  parts: BriefTextPart[],
  use: { module: "brief" | "video" | "ads" | "inbox" | "thinking_lab" | "ai_employee"; refId: string; label: string },
): Promise<string[]> {
  const check = await safeClaimCheck(ctx, parts, deps);
  const codes = check?.codes_used ?? [];
  if (!codes.length) return [];
  try {
    await deps.logCatalogClaimUses(ctx, { codes, module: use.module, ref_id: use.refId, label: use.label });
    return codes;
  } catch {
    return [];
  }
}

async function lookupRenderFootage(
  deps: HandlerDeps,
  ctx: McpAuthContext,
  fileKey: string,
): Promise<{ duration_seconds: number | null; scene_starts: number[]; scenes: Array<{ start: number; end: number; kind: string | null }> } | null> {
  try {
    const clip = await deps.getFootage(ctx, fileKey);
    const starts = (clip.scenes ?? [])
      .map((sc) => Number(sc.start_seconds))
      .filter((t) => Number.isFinite(t) && t > 0);
    const scenes = (clip.scenes ?? [])
      .map((sc) => ({
        start: Number(sc.start_seconds),
        end: Number(sc.end_seconds),
        kind: sc.scene_kind || null,
      }))
      .filter((sc) => Number.isFinite(sc.start) && Number.isFinite(sc.end));
    return { duration_seconds: clip.duration_seconds, scene_starts: [...new Set(starts)].sort((a, b) => a - b), scenes };
  } catch (error) {
    if (error instanceof Error && /not_found/.test(error.message)) return null;
    throw error;
  }
}

function forbidden() {
  return {
    isError: true as const,
    content: [{ type: "text" as const, text: "forbidden" }],
  };
}

function optionalString(value: unknown): string | null {
  return typeof value === "string" ? value : null;
}

function requiredString(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) throw new Error("invalid_input");
  return value;
}

function optionalNumber(value: unknown): number | null {
  return typeof value === "number" ? value : null;
}

function requiredBoolean(value: unknown): boolean {
  if (typeof value !== "boolean") throw new Error("invalid_input");
  return value;
}

function requiredNumber(value: unknown): number {
  if (typeof value !== "number" || !Number.isFinite(value)) throw new Error("invalid_input");
  return value;
}

async function noteCall(
  deps: HandlerDeps,
  ctx: McpAuthContext,
  toolName: McpToolName,
  outcome: ToolCallOutcome,
): Promise<void> {
  try {
    await deps.recordToolCall(ctx, toolName, outcome);
  } catch {
    // A missed audit row does not hide a finished tool result or turn a denial into a success.
  }
}

async function reload(deps: HandlerDeps, claims: AccessClaims): Promise<McpAuthContext | null> {
  try {
    return await deps.loadContext(claims);
  } catch (error) {
    if (error instanceof AuthzError) return null;
    throw error;
  }
}

/** SDK `registerTool` wraps this shape with `z.object`. Passing the Zod object itself drops `plan_month`. */
export function publishedToolShape(schema: ZodTypeAny): ZodRawShape {
  let current = schema;
  while (current instanceof z.ZodEffects) current = current.innerType();
  if (current instanceof z.ZodObject) return current.shape;
  throw new Error("invalid_tool_schema");
}

const toolInputs: Record<McpToolName, ZodTypeAny> = {
  "session.whoami": whoamiInput,
  "session.orgs.list": orgsListInput,
  "session.switchOrg": switchOrgInput,
  "content.plans.list": contentPlansInput,
  "content.calendar.list": calendarInput,
  "content.catalog.list": catalogInput,
  "content.pillars.balance": pillarsBalanceInput,
  "footage.search": searchFootageInput,
  "footage.get": getFootageInput,
  "footage.scenes.view": viewFootageScenesInput,
  "footage.scenes.strip": stripFootageScenesInput,
  "footage.bans.list": listFootageBansInput,
  "catalog.products.list": listCatalogProductsInput,
  "catalog.product.get": getCatalogProductInput,
  "catalog.product.photo.view": viewCatalogProductPhotoInput,
  "catalog.product.fields.preview": previewProductFieldsInput,
  "catalog.product.fields.update": confirmBriefInput,
  "catalog.locations.list": listCatalogLocationsInput,
  "catalog.location.get": getCatalogLocationInput,
  "catalog.location.photos.view": viewCatalogLocationPhotosInput,
  "catalog.talent.list": listCatalogTalentsInput,
  "catalog.talent.photos.view": viewCatalogTalentPhotosInput,
  "catalog.style.get": getCatalogStyleInput,
  "playbook.get": playbookGetInput,
  "catalog.prompts.get": getCatalogPromptsInput,
  "catalog.references.list": listCatalogReferencesInput,
  "catalog.reference.get": getCatalogReferenceInput,
  "catalog.shotlists.list": listCatalogShotJobsInput,
  "catalog.industry.templates.list": listIndustryTemplatesInput,
  "catalog.settings.get": getCatalogSettingsInput,
  "catalog.tags.list": listCatalogTagsInput,
  "catalog.industry.apply": applyIndustryTemplateInput,
  "catalog.claims.list": listClaimsInput,
  "catalog.claims.upsert.preview": claimUpsertPreviewInput,
  "catalog.claims.upsert": confirmFootageInput,
  "catalog.claims.approve": claimApproveInput,
  "thinking.claims.set": thinkingClaimsSetInput,
  "catalog.shotlist.get": getCatalogShotJobInput,
  "footage.scenes.upsert_batch.preview": upsertSceneBatchPreviewInput,
  "footage.scenes.upsert_batch": confirmFootageInput,
  "footage.usage.log.preview": usageLogPreviewInput,
  "footage.usage.log": confirmFootageInput,
  "footage.move.preview": moveFootagePreviewInput,
  "footage.move": confirmFootageInput,
  "footage.ban.add.preview": banAddPreviewInput,
  "footage.ban.add": confirmFootageInput,
  "footage.clips.upsert.preview": clipUpsertPreviewInput,
  "footage.clips.upsert": confirmFootageInput,
  "footage.clips.create.preview": clipCreatePreviewInput,
  "footage.clips.create": confirmFootageInput,
  "render.jobs.draft": renderJobDraftInput,
  "render.jobs.create.preview": renderJobCreatePreviewInput,
  "render.jobs.create": confirmFootageInput,
  "render.stills.create": renderStillsCreateInput,
  "render.stills.get": renderStillsGetInput,
  "render.jobs.list": renderJobsListInput,
  "render.jobs.get": renderJobsGetInput,
  "footage.delete.preview": deleteFootagePreviewInput,
  "footage.delete": confirmFootageInput,
  "footage.restore.preview": restoreFootagePreviewInput,
  "footage.restore": confirmFootageInput,
  "catalog.media.delete.preview": deleteCatalogMediaPreviewInput,
  "catalog.media.delete": confirmFootageInput,
  "catalog.media.restore.preview": restoreCatalogMediaPreviewInput,
  "catalog.media.restore": confirmFootageInput,
  "catalog.style.update.preview": styleUpdatePreviewInput,
  "catalog.style.update": confirmFootageInput,
  "catalog.reference.upsert.preview": referenceUpsertPreviewInput,
  "catalog.reference.upsert": confirmFootageInput,
  "catalog.shotlist.upsert.preview": shotlistUpsertPreviewInput,
  "catalog.shotlist.upsert": confirmFootageInput,
  "okr.cycles.list": cyclesInput,
  "okr.objectives.list": objectivesInput,
  "okr.departments.list": departmentsInput,
  "crm.leads.list": leadsInput,
  "inbox.conversations.list": inboxConversationsInput,
  "inbox.messages.list": inboxMessagesInput,
  "inbox.summary": inboxSummaryInput,
  "comments.list": commentsListInput,
  "comments.summary": commentsSummaryInput,
  "linkedin.performance": linkedinPerformanceInput,
  "ads.accounts.list": adsAccountsInput,
  "ads.performance.summary": adsPerformanceInput,
  "ads.performance.breakdown": adsBreakdownInput,
  "ads.audience.list": adsAudienceInput,
  "ads.performance.segments": adsSegmentsInput,
  "finance.income.list": incomeInput,
  "finance.income.create": createIncomeInput,
  "finance.income.update": updateIncomeSchema,
  "finance.expenses.list": expensesInput,
  "finance.expenses.create": createExpenseInput,
  "finance.expenses.update": updateExpenseSchema,
  "hr.employees.list": employeesInput,
  "payroll.runs.list": payrollRunsInput,
  "sales.visits.list": visitsInput,
  "pos.sales.daily": posDailyInput,
  "kol.campaigns.list": kolCampaignsInput,
  "kol.profiles.list": kolProfilesInput,
  "inventory.stock.list": stockInput,
  "inventory.summary.list": summaryListInput,
  "inventory.suppliers.list": supplierListInput,
  "recipes.costs.list": recipeCostsInput,
  "recipes.drafts.create": recipeDraftCreateInput,
  "recipes.drafts.list": recipeDraftListInput,
  "inventory.purchase_order.preview": purchaseOrderInput,
  "inventory.purchase_order.create": confirmInput,
  "inventory.purchase_order.open_list": openPurchaseOrdersInput,
  "inventory.purchase_order.receive.preview": receivePreviewInput,
  "inventory.purchase_order.receive": confirmInput,
  "inventory.adjustment.preview": adjustmentPreviewInput,
  "inventory.adjustment.create": confirmInput,
  "inventory.ingredient.preview": ingredientPreviewInput,
  "inventory.ingredient.create": confirmInput,
  "inventory.production.preview": productionPreviewInput,
  "inventory.production.create": confirmInput,
  "content.plans.create": createPlanInput,
  "content.briefs.create.preview": createBriefPreviewInput,
  "content.briefs.create": createBriefToolInput,
  "content.briefs.get": getBriefInput,
  "content.briefs.update.preview": updateBriefPreviewInput,
  "content.briefs.update": confirmBriefInput,
  "content.briefs.voice.list": listBriefVoiceInput,
  "content.briefs.voice.get": getBriefVoiceInput,
  "content.briefs.voice.generate": generateBriefVoiceInput,
  "content.plans.media.set_link": setPlanDriveLinkInput,
  "content.plans.media.upload.start": startMediaUploadInput,
  "content.plans.media.versions.list": listMediaVersionsInput,
  "content.plans.update": updatePlanSchema,
  "okr.objectives.create": createObjectiveInput,
  "okr.objectives.update": updateObjectiveSchema,
  "okr.objectives.department.create": createDepartmentObjectiveInput,
  "okr.objectives.individual.create": createIndividualObjectiveInput,
  "crm.leads.create": createLeadInput,
  "crm.leads.update": updateLeadSchema,
  "content.plans.schedule": schedulePlanInput,
  "leadmagnet.draft.read": draftReadInput,
  "leadmagnet.delivery.attach": deliveryAttachInput,
  "crm.leads.setStatus": setLeadStatusInput,
  "tasks.summary": taskSummaryInput,
  "tasks.list": taskListInput,
  "tasks.get": getTaskInput,
  "tasks.initiative.list": taskInitiativeInput,
  "tasks.workload": taskWorkloadInput,
  "tasks.completed.list": completedStepsInput,
  "tasks.create": createTaskInput,
  "tasks.update": updateTaskSchema,
  "tasks.delete": deleteTaskInput,
  "tasks.assign": assignTaskInput,
  "tasks.objective.link": linkTaskObjectiveInput,
  "tasks.initiative.take": takeInitiativeInput,
  "tasks.steps.list": taskStepsInput,
  "tasks.steps.create": createStepInput,
  "tasks.steps.update": updateStepSchema,
  "tasks.steps.complete": completeStepSchema,
  "tasks.steps.delete": deleteStepInput,
  "tasks.substeps.list": listSubstepsInput,
  "tasks.substeps.create": createSubstepInput,
  "tasks.steps.image.add": addStepImageInput,
  "habits.list": habitsListInput,
  "habits.check": habitCheckInput,
  "thinking.masters.list": mastersListInput,
  "thinking.definitions.read": definitionsReadInput,
  "thinking.tree.read": treeReadInput,
  "thinking.master.create": masterCreateInput,
  "thinking.bigthought.add": bigThoughtAddInput,
  "thinking.master.catalog.set": masterCatalogSetInput,
  "thinking.bigthought.lock": bigThoughtLockInput,
  "thinking.territory.add": territoryAddInput,
  "thinking.territory.lock": territoryLockInput,
  "thinking.angle.add": angleAddInput,
  "thinking.angle.lock": angleLockInput,
  "thinking.idea.add": ideaAddInput,
  "thinking.idea.lock": ideaLockInput,
  "thinking.master.update": masterUpdateInput,
  "thinking.bigthought.update": bigThoughtUpdateInput,
  "thinking.territory.update": territoryUpdateInput,
  "thinking.angle.update": angleUpdateInput,
  "thinking.idea.update": ideaUpdateInput,
  "thinking.pillars.recommend": pillarsRecommendInput,
  "thinking.pillar.set": pillarSetInput,
  "thinking.pillar.remove": pillarRemoveInput,
  "thinking.ideas.list": ideasListInput,
  "thinking.chain.read": chainReadInput,
  "thinking.execution.check": executionCheckInput,
  "thinking.plan.save": planSaveInput,
  "thinking.plan.direct": planDirectInput,
  "ai_employee.list": aiEmployeeListInput,
  "ai_employee.status": aiEmployeeNameInput,
  "ai_employee.runs.list": aiEmployeeRunsInput,
  "ai_employee.report": aiEmployeeReportInput,
  "ai_employee.queue.list": aiEmployeeNameInput,
  "ai_employee.command": aiEmployeeCommandInput,
  "ai_employee.chat": aiEmployeeChatInput,
  "ai_employee.schedule.update": aiEmployeeScheduleUpdateInput,
  "ai_employee.routines.list": aiEmployeeNameInput,
  "ai_employee.routine.upsert": aiEmployeeRoutineUpsertInput,
  "ai_employee.brief.get": aiEmployeeBriefGetInput,
  "ai_employee.brief.update": aiEmployeeBriefUpdateInput,
  "product_knowledge.list": productKnowledgeListInput,
};

export function publishedInputFor(name: McpToolName): ZodTypeAny {
  return toolInputs[name];
}

async function runTool(
  name: McpToolName,
  ctx: McpAuthContext,
  args: ToolArgs,
  deps: HandlerDeps,
  claims: AccessClaims,
): Promise<unknown> {
  switch (name) {
    case "session.whoami":
      return whoamiResult(ctx);
    case "session.orgs.list":
      return orgsListResult(ctx);
    case "session.switchOrg":
      if (!switchOrgInput.safeParse(args).success) throw new Error("invalid_input");
      return switchOrgResult(ctx, args, {
        switchOrganization: (organizationId) => deps.switchOrganization(ctx, organizationId),
        reload: async () => {
          const next = await reload(deps, claims);
          if (!next) throw new Error("not_a_member");
          return next;
        },
      });
    case "content.plans.list":
      return contentPlansResult(ctx, deps.listContentPlans);
    case "content.calendar.list":
      return calendarResult(ctx, optionalString(args.month), deps.listContentCalendar);
    case "content.catalog.list":
      return catalogResult(ctx, deps.listContentCatalog);
    case "content.pillars.balance": {
      const parsed = pillarsBalanceInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      return pillarsBalanceResult(ctx, parsed.data.month, deps.listContentPillarBalance);
    }
    case "okr.cycles.list":
      return cyclesResult(ctx, deps.listOkrCycles);
    case "okr.objectives.list":
      return objectivesResult(ctx, optionalString(args.cycle_id), deps.listOkrObjectives);
    case "okr.departments.list":
      return departmentsResult(ctx, deps.listOkrDepartments);
    case "crm.leads.list":
      return leadsResult(ctx, optionalString(args.status), deps.listCrmLeads);
    case "inbox.conversations.list": {
      const query = parseInboxConversationsQuery(args);
      if (!query) throw new Error("invalid_input");
      return inboxConversationsResult(ctx, query, deps.listInboxConversations);
    }
    case "inbox.messages.list": {
      const query = parseInboxMessagesQuery(args);
      if (!query) throw new Error("invalid_input");
      return inboxMessagesResult(ctx, query, deps.listInboxMessages);
    }
    case "inbox.summary": {
      const query = parseInboxSummaryQuery(args);
      if (!query) throw new Error("invalid_input");
      return inboxSummaryResult(ctx, query, deps.readInboxSummary, deps.readInboxCtwaAds);
    }
    case "comments.list": {
      const query = parseCommentsListQuery(args);
      if (!query) throw new Error("invalid_input");
      return commentsListResult(ctx, query, deps.readSocialComments);
    }
    case "comments.summary": {
      const query = parseCommentsSummaryQuery(args);
      if (!query) throw new Error("invalid_input");
      return commentsSummaryResult(ctx, query, deps.readSocialComments);
    }
    case "linkedin.performance": {
      const query = parseLinkedInPerformanceQuery(args);
      if (!query) throw new Error("invalid_input");
      return linkedinPerformanceResult(ctx, query, deps.readLinkedInPerformance);
    }
    case "ads.accounts.list":
      return adsAccountsResult(ctx, deps.listAdsAccounts);
    case "ads.performance.summary": {
      const query = parseAdsPerformanceQuery(args);
      if (!query) throw new Error("invalid_input");
      return adsPerformanceResult(ctx, query, deps.listAdsPerformance);
    }
    case "ads.performance.breakdown": {
      const query = parseAdsBreakdownQuery(args);
      if (!query) throw new Error("invalid_input");
      return attachCtwaToBreakdown(ctx, await adsBreakdownResult(ctx, query, deps.listAdsBreakdown), deps.readInboxCtwaAds);
    }
    case "ads.audience.list": {
      const query = parseAdsAudienceQuery(args);
      if (!query) throw new Error("invalid_input");
      return adsAudienceResult(ctx, query, deps.listAdsAudience);
    }
    case "ads.performance.segments": {
      const query = parseAdsSegmentsQuery(args);
      if (!query) throw new Error("invalid_input");
      return adsSegmentsResult(ctx, query, deps.listAdsSegments);
    }
    case "finance.income.list":
      return incomeResult(ctx, optionalString(args.month), deps.listIncomeTransactions);
    case "finance.expenses.list":
      return expensesResult(ctx, optionalString(args.month), deps.listExpenses);
    case "finance.income.create":
      return createIncomeResult(
        ctx,
        {
          transactionDate: requiredString(args.transaction_date),
          amount: requiredNumber(args.amount),
          customerName: optionalString(args.customer_name),
          paymentMethod: optionalString(args.payment_method),
          description: optionalString(args.description),
        },
        deps.createIncomeTransaction,
      );
    case "finance.income.update":
      if (!updateIncomeInput.safeParse(args).success) throw new Error("invalid_input");
      return updateIncomeResult(
        ctx,
        {
          id: requiredString(args.id),
          transactionDate: optionalString(args.transaction_date),
          amount: optionalNumber(args.amount),
          customerName: optionalString(args.customer_name),
          paymentMethod: optionalString(args.payment_method),
          description: optionalString(args.description),
        },
        deps.updateIncomeTransaction,
      );
    case "finance.expenses.create":
      return createExpenseResult(
        ctx,
        {
          expenseName: requiredString(args.expense_name),
          amount: requiredNumber(args.amount),
          createDate: requiredString(args.create_date),
          expenseType: requiredString(args.expense_type),
          category: requiredString(args.category),
          description: optionalString(args.description),
        },
        deps.createExpenseRecord,
      );
    case "finance.expenses.update":
      if (!updateExpenseInput.safeParse(args).success) throw new Error("invalid_input");
      return updateExpenseResult(
        ctx,
        {
          id: requiredString(args.id),
          expenseName: optionalString(args.expense_name),
          amount: optionalNumber(args.amount),
          createDate: optionalString(args.create_date),
          expenseType: optionalString(args.expense_type),
          category: optionalString(args.category),
          description: optionalString(args.description),
        },
        deps.updateExpenseRecord,
      );
    case "hr.employees.list":
      return employeesResult(ctx, deps.listEmployees);
    case "payroll.runs.list":
      return payrollRunsResult(ctx, optionalString(args.month), deps.listPayrollRuns);
    case "sales.visits.list":
      return visitsResult(ctx, optionalString(args.month), deps.listCustomerVisits);
    case "pos.sales.daily":
      return posDailyResult(ctx, optionalString(args.month), deps.listPosDailySales);
    case "kol.campaigns.list":
      return kolCampaignsResult(ctx, deps.listKolCampaigns);
    case "kol.profiles.list":
      return kolProfilesResult(ctx, deps.listKolProfiles);
    case "inventory.stock.list":
      return stockResult(ctx, deps.listInventoryStock);
    case "inventory.summary.list": {
      const parsed = summaryListInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      return summaryListResult(ctx, {
        outletId: parsed.data.outlet_id ?? null,
        kind: parsed.data.kind ?? null,
        dateStart: parsed.data.date_start ?? null,
        dateEnd: parsed.data.date_end ?? null,
        search: parsed.data.search ?? null,
      }, deps.listInventorySummary);
    }
    case "recipes.drafts.create": {
      const parsed = recipeDraftCreateInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const body = await deps.createRecipeDraft(ctx, recipeDraftCreate(parsed.data));
      return { ...body, how_to_read: RECIPE_DRAFT_HOW_TO_READ };
    }
    case "recipes.drafts.list": {
      const parsed = recipeDraftListInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      return deps.listRecipeDrafts(ctx, parsed.data.status ?? null);
    }
    case "recipes.costs.list": {
      const parsed = recipeCostsInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const body = await deps.listRecipeCosts(ctx, recipeCostsQuery(parsed.data));
      return { ...body, how_to_read: RECIPE_COSTS_HOW_TO_READ };
    }
    case "inventory.suppliers.list": {
      const parsed = supplierListInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const search = parsed.data.search ? parsed.data.search : null;
      const suppliers = await deps.listCatalogSuppliers(ctx, search);
      return {
        search,
        suppliers,
        how_to_read: suppliers.length === 0
          ? "No supplier matches. Tell the user; suppliers are added on the Inventory page. Do not invent a supplier_id. You may record the purchase with No Supplier only if the user agrees."
          : "Pass the id of the supplier the user meant as supplier_id. If more than one could match, ask the user which one.",
      };
    }
    case "inventory.purchase_order.preview": {
      const parsed = purchaseOrderInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const input = purchaseOrderWriteInput(parsed.data);
      const preview = await deps.previewInventoryPurchaseOrder(ctx, input);
      const signed = await deps.signInventoryConfirmation(ctx, "inventory.purchase_order.create", { ...input });
      return { ...preview, ...signed, next_step: CONFIRM_NEXT_STEP };
    }
    case "inventory.purchase_order.create": {
      const parsed = confirmInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const verified = await deps.verifyInventoryConfirmation(
        ctx,
        "inventory.purchase_order.create",
        parsed.data.confirm_token,
      );
      const input = purchaseOrderInputFromConfirmation(verified.payload);
      return deps.createInventoryPurchaseOrder(ctx, input, verified.confirmId);
    }
    case "inventory.purchase_order.open_list": {
      const parsed = openPurchaseOrdersInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const result = await deps.listOpenPurchaseOrders(ctx, parsed.data.outlet_id ?? null);
      return { ...result, how_to_read: OPEN_PURCHASE_ORDERS_HOW_TO_READ };
    }
    case "inventory.purchase_order.receive.preview": {
      const parsed = receivePreviewInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const input = receivePreviewArgs(parsed.data);
      const preview = await deps.previewReceivePurchaseOrder(ctx, input);
      const signed = preview.can_receive === true
        ? await deps.signInventoryConfirmation(ctx, "inventory.purchase_order.receive", {
          purchaseOrderId: String(preview.purchase_order_id),
          expectedTotal: Number(preview.total_value),
          comment: input.comment,
        })
        : null;
      return {
        ...preview,
        ...(signed ?? {}),
        how_to_read: RECEIVE_HOW_TO_READ,
        next_step: signed
          ? CONFIRM_NEXT_STEP
          : "This PO cannot be received now, so no confirm_token was issued. Explain blocked_reason to the user.",
      };
    }
    case "inventory.purchase_order.receive": {
      const parsed = confirmInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const verified = await deps.verifyInventoryConfirmation(
        ctx,
        "inventory.purchase_order.receive",
        parsed.data.confirm_token,
      );
      const input = receiveInputFromConfirmation(verified.payload);
      return deps.receivePurchaseOrder(ctx, input, verified.confirmId);
    }
    case "inventory.adjustment.preview": {
      const parsed = adjustmentPreviewInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const input = adjustmentPreviewArgs(parsed.data);
      const preview = await deps.previewStockAdjustment(ctx, input);
      const write = adjustmentWriteFromPreview(preview, input.reason);
      const signed = await deps.signInventoryConfirmation(ctx, "inventory.adjustment.create", { ...write });
      return { ...preview, ...signed, how_to_read: ADJUSTMENT_HOW_TO_READ, next_step: CONFIRM_NEXT_STEP };
    }
    case "inventory.adjustment.create": {
      const parsed = confirmInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const verified = await deps.verifyInventoryConfirmation(
        ctx,
        "inventory.adjustment.create",
        parsed.data.confirm_token,
      );
      const input = adjustmentInputFromConfirmation(verified.payload);
      return deps.createStockAdjustment(ctx, input, verified.confirmId);
    }
    case "inventory.ingredient.preview": {
      const parsed = ingredientPreviewInput.safeParse(args ?? {});
      if (!parsed.success) {
        const codes = parsed.error.issues.map((issue) => issue.message);
        if (codes.includes("ingredient_category_choice_required")) throw new Error("ingredient_category_choice_required");
        if (codes.includes("ingredient_cost_required")) throw new Error("ingredient_cost_required");
        throw new Error("invalid_input");
      }
      const input = ingredientWriteInput(parsed.data);
      const preview = await deps.writeInventoryIngredient(ctx, input, null);
      const signed = await deps.signInventoryConfirmation(ctx, "inventory.ingredient.create", { ...input });
      return {
        ...preview,
        category_display: preview.category_name
          ? `${preview.category_name}${preview.category_is_new ? " (new category)" : ""}`
          : "(no category)",
        ...signed,
        next_step: CONFIRM_NEXT_STEP,
      };
    }
    case "inventory.ingredient.create": {
      const parsed = confirmInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const verified = await deps.verifyInventoryConfirmation(
        ctx,
        "inventory.ingredient.create",
        parsed.data.confirm_token,
      );
      const input = ingredientInputFromConfirmation(verified.payload);
      return deps.writeInventoryIngredient(ctx, input, verified.confirmId);
    }
    case "inventory.production.preview": {
      const parsed = productionPreviewInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const preview = await deps.previewIngredientProduction(ctx, productionPreviewArgs(parsed.data));
      const payload = {
        outletId: String(preview.outlet_id),
        itemId: String(preview.item_id),
        qty: parsed.data.qty,
      };
      const signed = preview.can_produce === false
        ? null
        : await deps.signInventoryConfirmation(ctx, "inventory.production.create", payload);
      return {
        ...preview,
        ...(signed ?? {}),
        how_to_read: PRODUCTION_HOW_TO_READ,
        next_step: signed
          ? CONFIRM_NEXT_STEP
          : "Stock is not enough, so no confirm_token was issued. Tell the user which ingredients are short (short_of) and that they must be bought or produced first.",
      };
    }
    case "inventory.production.create": {
      const parsed = confirmInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const verified = await deps.verifyInventoryConfirmation(
        ctx,
        "inventory.production.create",
        parsed.data.confirm_token,
      );
      const input = productionInputFromConfirmation(verified.payload);
      return deps.createIngredientProduction(ctx, input, verified.confirmId);
    }
    case "content.plans.create":
      return createPlanResult(
        ctx,
        {
          title: requiredString(args.title),
          postDate: optionalString(args.post_date),
          brief: optionalString(args.brief),
        },
        deps.createContentPlan,
      );
    case "content.briefs.create.preview": {
      const parsed = createBriefPreviewInput.safeParse(args);
      if (!parsed.success) throw new Error("invalid_input");
      const { shotlist: rawShotlist, ...parsedInput } = parsed.data;
      const lines = fillBriefFromStoryboard(parsedInput, rawShotlist ?? null);
      const input = lines.input;
      const shotlistForCheck = lines.shotlist;
      // Same checks the save runs (table shape, row count), so a bad brief fails before the yes.
      buildBriefMarkdown(briefWriteFrom(input).sequences);
      if ((input.caption?.trim().length ?? 0) > 2200) throw new Error("invalid_input");
      const shotPhoto = catalogPresetPhotoLookup((address) => deps.getCatalogLocation(ctx, address));
      const withDefaults = shotlistForCheck ? await applyShotlistDefaults(shotlistForCheck, shotPhoto) : null;
      if (withDefaults?.unknownPresets.length) {
        return {
          error: "shot_preset_unknown",
          shots: withDefaults.unknownPresets,
          next_step: SHOT_PRESET_UNKNOWN_NEXT_STEP,
        };
      }
      const preparedShotlist = withDefaults
        ? await loadAndFillShotFotos(withDefaults.document, catalogShotFotoLookup(ctx, deps))
        : null;
      const shotlistCheck = preparedShotlist ? checkShotlistShots(preparedShotlist.document) : null;
      if (shotlistCheck?.errors.length) {
        return { error: "shotlist_check_failed", shotlist_check: shotlistCheck, next_step: SHOTLIST_CHECK_NEXT_STEP };
      }
      const shotlist = preparedShotlist ? normalizeShotlistDocument(preparedShotlist.document) : undefined;
      const pillarMonth = monthOfPostDate(input.post_date);
      const pillar = chosenPillar(await deps.listContentPillarBalance(ctx, pillarMonth), input.content_pillar_id);
      if (!pillar) {
        return {
          error: "content_pillar_invalid",
          content_pillar_id: input.content_pillar_id,
          next_step: "Not an active content pillar of this organization. Call content.pillars.balance, pick a content_pillar_id from its pillars, and preview again.",
        };
      }
      const claimCheck = await safeClaimCheck(
        ctx,
        [...createBriefTextParts(input), ...shotlistVisualParts(shotlist?.shots)],
        deps,
      );
      const signed = await deps.signContentConfirmation(ctx, "content.briefs.create", {
        input,
        shotlist: shotlist ?? null,
      });
      return {
        title: input.title,
        pillar: { ...pillar, month: pillarMonth },
        rows: input.sequences.reduce((sum, sequence) => sum + sequence.shots.length, 0),
        shotlist: shotlist
          ? {
            judul: typeof shotlist.judul === "string" ? shotlist.judul : null,
            shots: Array.isArray(shotlist.shots) ? shotlist.shots.length : 0,
          }
          : null,
        ...(preparedShotlist?.filled.length ? { fotos_filled: preparedShotlist.filled } : {}),
        ...(lines.voiceOverFilled ? { voice_over_filled: input.voice_over } : {}),
        ...(lines.shotLinesFilled.length ? { shot_lines_filled: lines.shotLinesFilled } : {}),
        ...(withDefaults && Object.keys(withDefaults.defaultsApplied).length
          ? { defaults_applied: withDefaults.defaultsApplied }
          : {}),
        ...(withDefaults?.presetsFilled.length ? { presets_filled: withDefaults.presetsFilled } : {}),
        ...(shotlistCheck?.warnings.length ? { shotlist_check: shotlistCheck } : {}),
        claim_check: claimCheck,
        ...signed,
        next_step: shotlist
          ? BRIEF_CREATE_PREVIEW_NEXT_STEP
          : `${BRIEF_CREATE_PREVIEW_NEXT_STEP} No shot list was sent: for a video that needs new footage, preview again with shotlist.`,
      };
    }
    case "content.briefs.create": {
      const parsed = createBriefToolInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const confirm = briefCreateConfirmRequest(parsed.data);
      if (confirm) {
        // The confirm path takes the token (and optional generate_voice): what is saved is what the user was shown.
        const verified = await deps.verifyContentConfirmation(ctx, "content.briefs.create", confirm.confirmToken);
        const { input, shotlist } = briefCreateFromConfirmation(verified.payload);
        const saved = await deps.createContentBriefConfirmed(ctx, briefWriteFrom(input), shotlist, verified.confirmId);
        const claimsUsed = await logClaimUses(ctx, deps, [...createBriefTextParts(input), ...shotlistVisualParts(shotlist?.shots)], {
          module: "brief",
          refId: saved.id,
          label: saved.title,
        });
        const voice = confirm.generateVoice
          ? await queueBriefVoiceAfterCreate(ctx, saved.id, deps.getContentBrief, deps.generateBriefVoiceClip)
          : null;
        return {
          saved: true,
          ...saved,
          ...(voice ? { voice_status: voice } : {}),
          ...(claimsUsed.length ? { claims_used: claimsUsed } : {}),
          next_step: briefCreateSavedNextStep(voice),
        };
      }
      const legacy = createBriefInput.safeParse(args);
      if (!legacy.success) throw new Error("invalid_input");
      const data = legacy.data;
      return createBriefResult(ctx, briefWriteFrom(data), deps.createContentBrief).then(async (saved) => {
        const pillar = data.content_pillar_id
          ? await deps.setContentPlanPillar(ctx, { id: saved.id, contentPillarId: data.content_pillar_id })
          : null;
        return {
          ...saved,
          ...(pillar ? { pillar_name: pillar.pillar_name } : {}),
          claim_check: await safeClaimCheck(ctx, createBriefTextParts(data), deps),
        };
      });
    }
    case "content.briefs.get":
      return getBriefResult(ctx, requiredString(args.id), deps.getContentBrief);
    case "content.briefs.update.preview": {
      const parsed = updateBriefPreviewInput.safeParse(args);
      if (!parsed.success) throw new Error("invalid_input");
      const input = briefPreviewArgs(parsed.data);
      const state = await deps.readContentBriefForUpdate(ctx, input.planId);
      const preview = previewBriefEdit(state, input);
      const signed = preview.write
        ? await deps.signContentConfirmation(ctx, "content.briefs.update", { ...preview.write })
        : null;
      const rowOf = new Map(state.shots.map((shot) => [shot.id, shot.rowIndex]));
      const claimCheck = preview.write
        ? await safeClaimCheck(
            ctx,
            briefTextParts({
              rows: (input.shots ?? []).map((shot) => ({
                vo: shot.vo,
                element: shot.element,
                label: `baris ${(rowOf.get(shot.shotId) ?? -1) + 1}`,
              })),
              voiceOver: input.voiceOver,
              caption: input.caption,
            }),
            deps,
          )
        : null;
      return {
        changes: preview.changes,
        will_return_to_need_review: preview.willReturnToNeedReview,
        ...(claimCheck ? { claim_check: claimCheck } : {}),
        ...(signed ?? {}),
        how_to_read: BRIEF_UPDATE_HOW_TO_READ,
        next_step: signed
          ? "Nothing is saved yet. Show the changes to the user and ask them to confirm. Call content.briefs.update with this confirm_token only after they clearly say yes."
          : "The text is already the same, so no confirm_token was issued. Tell the user nothing needs to change.",
      };
    }
    case "content.briefs.update": {
      const parsed = confirmBriefInput.safeParse(args ?? {});
      if (!parsed.success) throw new Error("invalid_input");
      const verified = await deps.verifyContentConfirmation(
        ctx,
        "content.briefs.update",
        parsed.data.confirm_token,
      );
      const write = briefUpdateFromConfirmation(verified.payload);
      const saved = await deps.confirmContentBrief(ctx, write, verified.confirmId);
      const claimsUsed = await logClaimUses(
        ctx,
        deps,
        [
          { where: "brief", text: write.brief },
          ...(write.caption.trim() ? [{ where: "caption", text: write.caption }] : []),
        ],
        { module: "brief", refId: write.planId, label: await deps.getContentBrief(ctx, write.planId).then((b) => b.title, () => "") },
      );
      return { saved: true, ...saved, ...(claimsUsed.length ? { claims_used: claimsUsed } : {}) };
    }
    case "content.briefs.voice.list":
      return listBriefVoiceResult(ctx, args, deps.listBriefVoiceClips);
    case "content.briefs.voice.get":
      return getBriefVoiceResult(ctx, args, deps.getBriefVoiceClip);
    case "content.briefs.voice.generate":
      return generateBriefVoiceResult(ctx, args, deps.generateBriefVoiceClip, deps.getContentBrief);
    case "content.plans.media.set_link":
      return setPlanDriveLinkResult(ctx, args, deps.setContentPlanDriveLink);
    case "content.plans.media.upload.start":
      return startMediaUploadResult(ctx, args, deps.startMediaUpload);
    case "content.plans.media.versions.list":
      return listMediaVersionsResult(ctx, args, deps.listMediaVersions);
    case "footage.search":
      return searchFootageResult(ctx, args, deps.searchFootage);
    case "footage.get":
      return getFootageResult(ctx, args, deps.getFootage);
    case "footage.scenes.view":
      return viewFootageScenesResult(ctx, args, deps.getFootage, deps.getFootageThumb);
    case "footage.scenes.strip":
      if (!deps.getFootageStrip) throw new Error("invalid_input: footage.scenes.strip is not available here");
      return stripFootageScenesResult(ctx, args, deps.getFootage, deps.getFootageStrip);
    case "footage.bans.list":
      return listFootageBansResult(ctx, args, deps.listFootageBans);
    case "catalog.products.list":
      return listCatalogProductsResult(ctx, args, deps.listCatalogProducts);
    case "catalog.product.get":
      return getCatalogProductResult(ctx, args, deps.getCatalogProduct);
    case "catalog.product.photo.view":
      return viewCatalogProductPhotoResult(ctx, args, deps.getCatalogProductPhotos, deps.getCatalogPhoto);
    case "catalog.product.fields.preview":
      return previewProductFieldsResult(ctx, args, deps.loadProductFieldContext, deps.signContentConfirmation);
    case "catalog.product.fields.update":
      return applyProductFieldsResult(ctx, args, deps.verifyContentConfirmation, deps.applyCatalogProductFields);
    case "catalog.locations.list":
      return listCatalogLocationsResult(ctx, args, deps.listCatalogLocations);
    case "catalog.location.get":
      return getCatalogLocationResult(ctx, args, deps.getCatalogLocation);
    case "catalog.location.photos.view":
      return viewCatalogLocationPhotosResult(ctx, args, deps.getCatalogLocationPhotos, deps.getCatalogPhoto);
    case "catalog.talent.list":
      return listCatalogTalentsResult(ctx, args, deps.listCatalogTalents);
    case "catalog.talent.photos.view":
      return viewCatalogTalentPhotosResult(ctx, args, deps.getCatalogTalentPhotos, deps.getCatalogPhoto);
    case "playbook.get":
      return playbookGetResult(args);
    case "catalog.style.get":
      return getCatalogStyleResult(ctx, args, deps.getCatalogStyle);
    case "catalog.prompts.get":
      return getCatalogPromptsResult(ctx, args, deps.getCatalogPrompts);
    case "catalog.references.list":
      return listCatalogReferencesResult(ctx, args, deps.listCatalogReferences);
    case "catalog.reference.get":
      return getCatalogReferenceResult(ctx, args, deps.getCatalogReference);
    case "catalog.shotlists.list":
      return listCatalogShotJobsResult(ctx, args, deps.listCatalogShotJobs);
    case "catalog.shotlist.get":
      return getCatalogShotJobResult(ctx, args, deps.getCatalogShotJob);
    case "catalog.industry.templates.list":
      return listIndustryTemplatesResult(ctx, args, deps.listIndustryTemplates);
    case "catalog.settings.get":
      return getCatalogSettingsResult(ctx, args, deps.getCatalogSettings);
    case "catalog.tags.list":
      return listCatalogTagsResult(ctx, args, deps.getCatalogSettings);
    case "catalog.industry.apply":
      return applyIndustryTemplateResult(ctx, args, deps.applyIndustryTemplate);
    case "catalog.claims.list":
      return listClaimsResult(ctx, args, deps.listCatalogClaims);
    case "catalog.claims.upsert.preview":
      return previewClaimUpsertResult(ctx, args, deps.previewCatalogClaimUpsert, deps.signFootageConfirmation);
    case "catalog.claims.upsert":
      return applyClaimUpsertResult(ctx, args, deps.verifyFootageConfirmation, deps.applyCatalogClaimUpsert);
    case "catalog.claims.approve":
      return approveClaimResult(ctx, args, deps.approveCatalogClaim);
    case "footage.scenes.upsert_batch.preview":
      return previewSceneBatchResult(ctx, args, deps.previewFootageSceneBatch, deps.signFootageConfirmation);
    case "footage.scenes.upsert_batch":
      return applySceneBatchResult(ctx, args, deps.verifyFootageConfirmation, deps.applyFootageSceneBatch);
    case "footage.usage.log.preview":
      return previewUsageLogResult(ctx, args, deps.previewFootageUsage, deps.signFootageConfirmation);
    case "footage.usage.log":
      return applyUsageLogResult(ctx, args, deps.verifyFootageConfirmation, deps.applyFootageUsage);
    case "footage.move.preview":
      return previewMoveFootageResult(ctx, args, deps.previewFootageMove, deps.signFootageConfirmation);
    case "footage.move":
      return applyMoveFootageResult(ctx, args, deps.verifyFootageConfirmation, deps.applyFootageMove);
    case "footage.ban.add.preview":
      return previewBanAddResult(ctx, args, deps.previewFootageBan, deps.signFootageConfirmation);
    case "footage.ban.add":
      return applyBanAddResult(ctx, args, deps.verifyFootageConfirmation, deps.applyFootageBan);
    case "footage.clips.upsert.preview":
      return previewClipUpsertResult(ctx, args, deps.previewFootageClip, deps.signFootageConfirmation);
    case "footage.clips.upsert":
      return applyClipUpsertResult(ctx, args, deps.verifyFootageConfirmation, deps.applyFootageClip);
    case "footage.clips.create.preview":
      return previewClipCreateResult(ctx, args, deps.previewFootageClipCreate, deps.signFootageConfirmation);
    case "footage.clips.create":
      return applyClipCreateResult(ctx, args, deps.verifyFootageConfirmation, deps.applyFootageClipCreate);
    case "render.jobs.draft": {
      const draft = await draftRenderJobResult(
        ctx,
        args,
        deps.getCatalogStyle,
        (c, fileKey) => lookupRenderFootage(deps, c, fileKey),
        async (c, planId) => {
          try {
            const brief = await deps.getContentBrief(c, planId);
            const rows = (brief.storyboard?.sequences ?? []).flatMap((q) =>
              q.shots.map((shot) => {
                const cell = shot as { vo?: string | null; timing?: string | null };
                return { vo: cell.vo ?? null, timing: cell.timing ?? null };
              }),
            );
            return { title: brief.title, caption: brief.caption, voice_over: brief.voice_over, rows };
          } catch {
            return null;
          }
        },
        async (c) => (await deps.listCatalogReferences(c)).references.map((r) => ({ id: r.id, title: r.title })),
        async (c, planId, rowIndex) => {
          try {
            const got = await deps.getBriefVoiceClip(c, { planId, clipId: null, rowIndex, includeBase64: false });
            return { duration_seconds: got.clip.duration_seconds, words: got.clip.words ?? null, file_name: got.clip.file_name };
          } catch (error) {
            if (error instanceof Error && /not_found/.test(error.message)) return null;
            throw error;
          }
        },
        deps.saveRenderDraft,
        deps.getRenderPlanStatus,
        deps.getAgentMatting,
      );
      const claimCheck = await safeClaimCheck(ctx, renderTextParts((draft as { spec?: unknown }).spec), deps);
      return claimCheck ? { ...draft, claim_check: claimCheck } : draft;
    }
    case "render.jobs.create.preview":
      return previewRenderJobResult(
        ctx,
        args,
        deps.previewRenderJob,
        deps.signFootageConfirmation,
        deps.getCatalogStyle,
        (c, fileKey) => lookupRenderFootage(deps, c, fileKey),
        { get: deps.getRenderDraft, update: deps.updateRenderDraft },
      );
    case "render.jobs.create": {
      const saved = await applyRenderJobResult(ctx, args, deps.verifyFootageConfirmation, deps.applyRenderJob);
      if (saved.job_id && deps.getRenderJob) {
        try {
          const job = await deps.getRenderJob(ctx, { job_id: saved.job_id, plan_id: null });
          const claimsUsed = await logClaimUses(ctx, deps, renderTextParts(job.spec), {
            module: "video",
            refId: job.plan_id ?? job.job_id,
            label: job.title,
          });
          if (claimsUsed.length) return { ...saved, claims_used: claimsUsed };
        } catch {
          /* the render is queued; the trace is best effort */
        }
      }
      return saved;
    }
    case "render.stills.create":
      return createStillsResult(
        ctx,
        args,
        deps.previewRenderJob,
        deps.applyRenderJob,
        deps.getCatalogStyle,
        (c, fileKey) => lookupRenderFootage(deps, c, fileKey),
        { get: deps.getRenderDraft, update: deps.updateRenderDraft },
        { listRenderJobs: deps.listRenderJobs, downloadRenderStill: deps.downloadRenderStill },
        deps.getRenderPlanStatus,
      );
    case "render.stills.get":
      return getStillsResult(ctx, args, { listRenderJobs: deps.listRenderJobs, downloadRenderStill: deps.downloadRenderStill });
    case "render.jobs.list":
      return listRenderJobsResult(ctx, args, deps.listRenderJobs);
    case "render.jobs.get":
      if (!deps.getRenderJob) throw new Error("invalid_input: render.jobs.get is not available here");
      return getRenderJobResult(ctx, args, deps.getRenderJob, deps.saveRenderDraft);
    case "footage.delete.preview":
      return previewDeleteFootageResult(ctx, args, deps.previewFootageDelete, deps.signFootageConfirmation);
    case "footage.delete":
      return applyDeleteFootageResult(ctx, args, deps.verifyFootageConfirmation, deps.applyFootageDelete);
    case "footage.restore.preview":
      return previewRestoreFootageResult(ctx, args, deps.previewFootageRestore, deps.signFootageConfirmation);
    case "footage.restore":
      return applyRestoreFootageResult(ctx, args, deps.verifyFootageConfirmation, deps.applyFootageRestore);
    case "catalog.media.delete.preview":
      return previewDeleteCatalogMediaResult(ctx, args, deps.previewCatalogMediaDelete, deps.signFootageConfirmation);
    case "catalog.media.delete":
      return applyDeleteCatalogMediaResult(ctx, args, deps.verifyFootageConfirmation, deps.applyCatalogMediaDelete);
    case "catalog.media.restore.preview":
      return previewRestoreCatalogMediaResult(ctx, args, deps.previewCatalogMediaRestore, deps.signFootageConfirmation);
    case "catalog.media.restore":
      return applyRestoreCatalogMediaResult(ctx, args, deps.verifyFootageConfirmation, deps.applyCatalogMediaRestore);
    case "catalog.style.update.preview":
      return previewCatalogStyleUpdateResult(ctx, args, deps.previewCatalogStyleUpdate, deps.signFootageConfirmation);
    case "catalog.style.update":
      return applyCatalogStyleUpdateResult(ctx, args, deps.verifyFootageConfirmation, deps.applyCatalogStyleUpdate);
    case "catalog.reference.upsert.preview":
      return previewCatalogReferenceUpsertResult(ctx, args, deps.previewCatalogReferenceUpsert, deps.signFootageConfirmation);
    case "catalog.reference.upsert":
      return applyCatalogReferenceUpsertResult(ctx, args, deps.verifyFootageConfirmation, deps.applyCatalogReferenceUpsert);
    case "catalog.shotlist.upsert.preview": {
      const out = await previewCatalogShotlistUpsertResult(
        ctx,
        args,
        deps.previewCatalogShotJobUpsert,
        deps.signFootageConfirmation,
        catalogShotFotoLookup(ctx, deps),
        catalogPresetPhotoLookup((address) => deps.getCatalogLocation(ctx, address)),
      );
      if (out.error) return out;
      const { prepared_shots: preparedShots, ...shown } = out;
      const claimCheck = await safeClaimCheck(ctx, shotlistVisualParts(preparedShots), deps);
      return claimCheck ? { ...shown, claim_check: claimCheck } : shown;
    }
    case "catalog.shotlist.upsert":
      return applyCatalogShotlistUpsertResult(ctx, args, deps.verifyFootageConfirmation, deps.applyCatalogShotJobUpsert);
    case "content.plans.update": {
      const parsed = updatePlanInput.safeParse(args);
      if (!parsed.success) throw new Error("invalid_input");
      const { id, title, post_date: postDate, content_pillar_id: contentPillarId } = parsed.data;
      const updated = title != null || postDate != null
        ? await updatePlanResult(ctx, { id, title: title ?? null, postDate: postDate ?? null }, deps.updateContentPlan)
        : null;
      const pillar = contentPillarId ? await deps.setContentPlanPillar(ctx, { id, contentPillarId }) : null;
      if (!pillar) return updated;
      return { ...(updated ?? { id: pillar.id, title: pillar.title }), content_pillar_id: pillar.content_pillar_id, pillar_name: pillar.pillar_name };
    }
    case "okr.objectives.create":
      return createObjectiveResult(
        ctx,
        {
          cycleId: requiredString(args.cycle_id),
          title: requiredString(args.title),
          whyImportant: optionalString(args.why_important),
          status: optionalString(args.status),
        },
        deps.createCompanyObjective,
      );
    case "okr.objectives.update":
      if (!updateObjectiveInput.safeParse(args).success) throw new Error("invalid_input");
      return updateObjectiveResult(
        ctx,
        {
          id: requiredString(args.id),
          level: requiredString(args.level) as "company" | "department" | "individual",
          title: optionalString(args.title),
          status: optionalString(args.status),
        },
        deps.updateObjective,
      );
    case "okr.objectives.department.create":
      return createDepartmentObjectiveResult(
        ctx,
        {
          companyObjectiveId: requiredString(args.company_objective_id),
          departmentId: requiredString(args.department_id),
          title: requiredString(args.title),
          description: optionalString(args.description),
          status: optionalString(args.status),
        },
        deps.createDepartmentObjective,
      );
    case "okr.objectives.individual.create":
      return createIndividualObjectiveResult(
        ctx,
        {
          departmentObjectiveId: requiredString(args.department_objective_id),
          title: requiredString(args.title),
          description: optionalString(args.description),
          status: optionalString(args.status),
          employeeId: optionalString(args.employee_id),
        },
        deps.createIndividualObjective,
      );
    case "crm.leads.create":
      return createLeadResult(
        ctx,
        {
          client: requiredString(args.client),
          title: requiredString(args.title),
          category: requiredString(args.category),
          source: optionalString(args.source),
          fuPriority: optionalString(args.fu_priority),
          status: optionalString(args.status),
        },
        deps.createLead,
      );
    case "crm.leads.update":
      if (!updateLeadInput.safeParse(args).success) throw new Error("invalid_input");
      return updateLeadResult(
        ctx,
        {
          id: requiredString(args.id),
          client: optionalString(args.client),
          title: optionalString(args.title),
          category: optionalString(args.category),
          source: optionalString(args.source),
          fuPriority: optionalString(args.fu_priority),
        },
        deps.updateLead,
      );
    case "content.plans.schedule": {
      const planId = requiredString(args.id);
      const result = await schedulePlanResult(ctx, planId, deps.scheduleContentPlan);
      // Last guard before it goes live: the caption's claims against the Daftar Klaim (a warning, never a block).
      const caption = await deps.getContentBrief(ctx, planId).then((b) => b.caption ?? "", () => "");
      const claimCheck = caption.trim() ? await safeClaimCheck(ctx, [{ where: "caption", text: caption }], deps) : null;
      return claimCheck && claimCheck.needs_attention ? { ...result, claim_check: claimCheck } : result;
    }
    case "leadmagnet.draft.read":
      return draftReadResult(ctx, optionalString(args.campaign_id), deps.listLeadMagnetDrafts);
    case "leadmagnet.delivery.attach":
      return deliveryAttachResult(
        ctx,
        { campaignId: requiredString(args.campaign_id), fileUrl: requiredString(args.file_url) },
        deps.attachLeadMagnetDelivery,
      );
    case "crm.leads.setStatus":
      return setLeadStatusResult(
        ctx,
        { id: requiredString(args.id), status: requiredString(args.status) },
        deps.setLeadStatus,
      );
    case "tasks.summary":
      return taskSummaryResult(ctx, optionalString(args.month), deps.listTaskSummary);
    case "tasks.list":
      return taskListResult(ctx, optionalString(args.status), optionalString(args.month), deps.listTasks);
    case "tasks.get":
      return getTaskResult(ctx, requiredString(args.task_id), deps.getTask);
    case "tasks.initiative.list":
      return taskInitiativeResult(ctx, deps.listTaskInitiative);
    case "tasks.workload":
      return taskWorkloadResult(ctx, optionalString(args.timeframe), deps.listTaskWorkload);
    case "tasks.completed.list":
      return completedStepsResult(ctx, optionalString(args.month), deps.listCompletedSteps);
    case "tasks.create":
      return createTaskResult(
        ctx,
        {
          title: requiredString(args.title),
          description: optionalString(args.description),
          priority: optionalString(args.priority),
          dueDate: optionalString(args.due_date),
          employeeId: optionalString(args.employee_id),
          planMonth: requiredString(args.plan_month),
        },
        deps.createTask,
      );
    case "tasks.update":
      if (!updateTaskInput.safeParse(args).success) throw new Error("invalid_input");
      return updateTaskResult(
        ctx,
        {
          id: requiredString(args.id),
          title: optionalString(args.title),
          priority: optionalString(args.priority),
          dueDate: optionalString(args.due_date),
          planMonth: optionalString(args.plan_month),
        },
        deps.updateTask,
      );
    case "tasks.delete":
      return deleteTaskResult(ctx, requiredString(args.id), deps.deleteTask);
    case "tasks.assign":
      return assignTaskResult(
        ctx,
        {
          id: requiredString(args.id),
          employeeId: requiredString(args.employee_id),
          dueDate: optionalString(args.due_date),
        },
        deps.assignTask,
      );
    case "tasks.objective.link":
      return linkTaskObjectiveResult(
        ctx,
        {
          taskId: requiredString(args.task_id),
          individualObjectiveId: requiredString(args.individual_objective_id),
        },
        deps.linkTaskObjective,
      );
    case "tasks.initiative.take":
      return takeInitiativeResult(
        ctx,
        {
          id: requiredString(args.id),
          level: requiredString(args.level),
          dueDate: requiredString(args.due_date),
          employeeId: optionalString(args.employee_id),
        },
        deps.takeTaskInitiative,
      );
    case "tasks.steps.list":
      return taskStepsResult(ctx, requiredString(args.task_id), deps.listTaskSteps);
    case "tasks.steps.create":
      return createStepResult(
        ctx,
        {
          taskId: requiredString(args.task_id),
          title: requiredString(args.title),
          description: optionalString(args.description),
        },
        deps.createTaskStep,
      );
    case "tasks.steps.update":
      return updateStepResult(
        ctx,
        {
          id: requiredString(args.id),
          title: requiredString(args.title),
          description: typeof args.description === "string" ? args.description : null,
        },
        deps.updateTaskStep,
      );
    case "tasks.steps.complete":
      return completeStepResult(
        ctx,
        { id: requiredString(args.id), completed: args.completed !== false },
        deps.setTaskStepCompleted,
      );
    case "tasks.steps.delete":
      return deleteStepResult(ctx, requiredString(args.id), deps.deleteTaskStep);
    case "tasks.substeps.list":
      return listSubstepsResult(ctx, requiredString(args.step_id), deps.listTaskSubsteps);
    case "tasks.substeps.create":
      return createSubstepResult(
        ctx,
        { stepId: requiredString(args.step_id), title: requiredString(args.title) },
        deps.createTaskSubstep,
      );
    case "tasks.steps.image.add":
      return addStepImageResult(
        ctx,
        { stepId: requiredString(args.step_id), imageUrl: requiredString(args.image_url) },
        deps.attachTaskStepImage,
      );
    case "habits.list":
      return habitsListResult(ctx, optionalString(args.date), deps.listHabits);
    case "thinking.definitions.read":
      return definitionsReadResult(ctx, args, deps.readThinkingDefinitions);
    case "thinking.masters.list":
      return mastersListResult(ctx, deps.listThinkingMasters);
    case "thinking.tree.read":
      return treeReadResult(ctx, requiredString(args.master_thought_id), deps.readThinkingTree);
    case "thinking.master.create":
      return linkClaimsAfterWrite(
        ctx,
        await masterCreateResult(ctx, args, deps.createThinkingMaster),
        "master",
        (args as { claim_codes?: string[] }).claim_codes,
        deps.setThinkingClaimLinks,
      );
    case "thinking.bigthought.add":
      return bigThoughtAddResult(ctx, args, deps.addThinkingBigThought);
    case "thinking.master.catalog.set":
      return masterCatalogSetResult(ctx, args, deps.setThinkingMasterCatalog);
    case "thinking.bigthought.lock":
      return bigThoughtLockResult(ctx, args, deps.lockThinkingBigThoughts);
    case "thinking.territory.add":
      return territoryAddResult(ctx, args, deps.addThinkingTerritory);
    case "thinking.territory.lock":
      return territoryLockResult(ctx, args, deps.lockThinkingTerritories);
    case "thinking.angle.add":
      return linkClaimsAfterWrite(
        ctx,
        await angleAddResult(ctx, args, deps.addThinkingAngle),
        "angle",
        (args as { claim_codes?: string[] }).claim_codes,
        deps.setThinkingClaimLinks,
      );
    case "thinking.claims.set":
      return thinkingClaimsSetResult(ctx, args, deps.setThinkingClaimLinks);
    case "thinking.angle.lock":
      return angleLockResult(ctx, args, deps.lockThinkingAngles);
    case "thinking.idea.add":
      return ideaAddResult(ctx, args, deps.addThinkingIdea);
    case "thinking.idea.lock":
      return ideaLockResult(ctx, args, deps.lockThinkingIdeas);
    case "thinking.master.update":
      return masterUpdateResult(ctx, args, deps.updateThinkingMaster);
    case "thinking.bigthought.update":
      return bigThoughtUpdateResult(ctx, args, deps.updateThinkingBigThought);
    case "thinking.territory.update":
      return territoryUpdateResult(ctx, args, deps.updateThinkingTerritory);
    case "thinking.angle.update":
      return angleUpdateResult(ctx, args, deps.updateThinkingAngle);
    case "thinking.idea.update":
      return ideaUpdateResult(ctx, args, deps.updateThinkingIdea);
    case "thinking.pillars.recommend":
      return pillarsRecommendResult(ctx, args, deps.recommendThinkingPillars);
    case "thinking.pillar.set":
      return pillarSetResult(ctx, args, deps.setThinkingPillar);
    case "thinking.pillar.remove":
      return pillarRemoveResult(ctx, args, deps.removeThinkingPillar);
    case "thinking.ideas.list":
      return ideasListResult(ctx, deps.listThinkingIdeas);
    case "thinking.chain.read":
      return chainReadResult(ctx, requiredString(args.idea_id), deps.readThinkingChain);
    case "thinking.execution.check": {
      const checked = await executionCheckResult(ctx, args, deps.checkThinkingExecution);
      // The script's claims against the Daftar Klaim, and the claims inherited from the Angle and Master Thought.
      const script = (args as { script?: ThinkingScriptLike; idea_id?: string } | null)?.script;
      const ideaId = (args as { idea_id?: unknown } | null)?.idea_id;
      const parts = thinkingScriptParts(script);
      const [claimCheck, chain] = await Promise.all([
        parts.length ? safeClaimCheck(ctx, parts, deps) : Promise.resolve(null),
        typeof ideaId === "string" ? deps.thinkingChainClaims(ctx, { idea_id: ideaId }).catch(() => null) : Promise.resolve(null),
      ]);
      const blocking = chain ? blockingClaims(chain.claims) : [];
      return {
        ...checked,
        ...(claimCheck && claimCheck.needs_attention ? { claim_check: claimCheck } : {}),
        ...(chain?.claims.length ? { inherited_claims: chain.claims } : {}),
        ...(blocking.length
          ? { brief_blocked_by_claims: blocking.map((c) => c.code), claims_note: "Brainstorming is fine, but thinking.plan.save refuses this until these claims are approved in Office." }
          : {}),
      };
    }
    case "thinking.plan.save":
    case "thinking.plan.direct": {
      // An Execution inherits the claims of its Angle and Master Thought: a plan waits until every one is approved.
      const a = (args ?? {}) as { execution_id?: unknown; idea_id?: unknown };
      const ref = name === "thinking.plan.save"
        ? { execution_id: typeof a.execution_id === "string" ? a.execution_id : undefined }
        : { idea_id: typeof a.idea_id === "string" ? a.idea_id : undefined };
      if (ref.execution_id || ref.idea_id) {
        const chain = await deps.thinkingChainClaims(ctx, ref).catch(() => null);
        const blocking = chain ? blockingClaims(chain.claims) : [];
        if (blocking.length) {
          return {
            error: "claims_not_approved",
            claims: blocking,
            next_step:
              "Not saved. This Idea's Angle or Master Thought rests on claims that are not approved yet. Tell the user each code and text, " +
              "and ask an owner or admin to approve them in Office (Content Studio → Klaim), or remove them from the Angle with thinking.claims.set " +
              "and rewrite the script without them. Then try again.",
          };
        }
      }
      const saved = name === "thinking.plan.save"
        ? await planSaveResult(ctx, args, deps.saveThinkingPlan)
        : await planDirectResult(ctx, args, deps.saveThinkingPlanDirect);
      const brief = await deps.getContentBrief(ctx, saved.id).catch(() => null);
      const claimCheck = brief
        ? await safeClaimCheck(ctx, [
            ...(brief.voice_over ? [{ where: "voice over", text: brief.voice_over }] : []),
            ...(brief.caption ? [{ where: "caption", text: brief.caption }] : []),
          ], deps)
        : null;
      if (claimCheck?.codes_used.length) {
        await deps
          .logCatalogClaimUses(ctx, { codes: claimCheck.codes_used, module: "brief", ref_id: saved.id, label: saved.title })
          .catch(() => null);
      }
      return claimCheck && claimCheck.needs_attention ? { ...saved, claim_check: claimCheck } : saved;
    }
    case "habits.check":
      return habitCheckResult(
        ctx,
        {
          habitId: requiredString(args.habit_id),
          checked: requiredBoolean(args.checked),
          date: optionalString(args.date),
          index: optionalNumber(args.index),
        },
        deps.checkHabit,
      );
    case "ai_employee.list":
      return deps.listAiEmployees(ctx);
    case "ai_employee.status":
      return deps.aiEmployeeStatus(ctx, requiredString(args.employee_name));
    case "ai_employee.runs.list":
      return deps.aiEmployeeRuns(ctx, requiredString(args.employee_name), optionalNumber(args.limit));
    case "ai_employee.report":
      return deps.aiEmployeeReport(ctx, requiredString(args.employee_name), requiredString(args.period));
    case "ai_employee.queue.list":
      return deps.aiEmployeeQueueList(ctx, requiredString(args.employee_name));
    case "ai_employee.command":
      return deps.aiEmployeeCommand(ctx, {
        employeeName: requiredString(args.employee_name),
        instruction: requiredString(args.instruction),
        dryRun: typeof args.dry_run === "boolean" ? args.dry_run : null,
      });
    case "ai_employee.chat":
      return deps.aiEmployeeChat(ctx, {
        employeeName: requiredString(args.employee_name),
        message: requiredString(args.message),
      });
    case "ai_employee.schedule.update":
      return deps.aiEmployeeScheduleUpdate(ctx, {
        employeeName: requiredString(args.employee_name),
        sopCode: requiredString(args.sop_code),
        weekday: requiredNumber(args.weekday),
        startLocal: requiredString(args.start_local),
        dueLocal: requiredString(args.due_local),
        isActive: requiredBoolean(args.is_active),
      });
    case "ai_employee.routines.list":
      return deps.aiEmployeeRoutinesList(ctx, requiredString(args.employee_name));
    case "ai_employee.routine.upsert":
      return deps.aiEmployeeRoutineUpsert(ctx, {
        employeeName: requiredString(args.employee_name),
        actionCode: requiredString(args.action_code),
        cadence: requiredString(args.cadence),
        weekday: optionalNumber(args.weekday),
        weekdays: Array.isArray(args.weekdays) ? args.weekdays.filter((day): day is number => typeof day === "number") : null,
        timeLocal: requiredString(args.time_local),
        isActive: requiredBoolean(args.is_active),
      });
    case "ai_employee.brief.get":
      return deps.aiEmployeeBriefGet(ctx, requiredString(args.employee_name));
    case "ai_employee.brief.update":
      return deps.aiEmployeeBriefUpdate(ctx, requiredString(args.employee_name), {
        serviceIds: Array.isArray(args.service_ids) ? args.service_ids.map((id) => String(id)) : [],
        audience: typeof args.audience === "string" ? args.audience : "",
        personaIds: Array.isArray(args.persona_ids) ? args.persona_ids.map((id) => String(id)) : [],
        voice: typeof args.voice === "string" ? args.voice : "",
        requiredNotes: typeof args.required_notes === "string" ? args.required_notes : "",
        forbiddenNotes: typeof args.forbidden_notes === "string" ? args.forbidden_notes : "",
        pillarIds: Array.isArray(args.pillar_ids) ? args.pillar_ids.map((id) => String(id)) : [],
        productKnowledgeIds: Array.isArray(args.product_knowledge_ids) ? args.product_knowledge_ids.map((id) => String(id)) : [],
        ...(Array.isArray(args.angle_ids) ? { angleIds: args.angle_ids.map((id) => String(id)) } : {}),
        ...(Array.isArray(args.repeat_voices)
          ? {
              repeatVoices: args.repeat_voices
                .map((voice) => String(voice).trim())
                .filter((voice) => voice.length > 0)
                .slice(0, 3),
            }
          : {}),
      });
    case "product_knowledge.list":
      return deps.listProductKnowledge(ctx, {
        serviceId: optionalString(args.service_id),
        subServiceId: optionalString(args.sub_service_id),
        search: optionalString(args.search),
        limit: optionalNumber(args.limit),
      });
  }
}

export async function handleMcpRequest(
  request: Request,
  claims: AccessClaims,
  deps: HandlerDeps,
): Promise<Response> {
  let ctx: McpAuthContext;
  try {
    ctx = await deps.loadContext(claims);
  } catch (error) {
    if (error instanceof AuthzError) {
      return Response.json({ error: error.message }, { status: error.status });
    }
    throw error;
  }

  const server = new McpServer(
    { name: "synckerja", version: "0.1.0" },
    { instructions: MCP_SERVER_INSTRUCTIONS },
  );
  for (const tool of filterTools(ctx)) {
    server.registerTool(
      tool.name,
      { description: tool.description, inputSchema: publishedToolShape(toolInputs[tool.name]) },
      async (args) => {
        const slot = ctx.membershipActive
          ? await deps.takeToolSlot(ctx)
          : { allowed: true, recordDenial: false };
        if (!slot.allowed) {
          if (slot.recordDenial) await noteCall(deps, ctx, tool.name, "rate_limited");
          return { isError: true as const, content: [{ type: "text" as const, text: "rate_limited" }] };
        }
        const fresh = await reload(deps, claims);
        if (!fresh || !isToolVisible(tool.name, fresh)) {
          await noteCall(deps, fresh ?? ctx, tool.name, "forbidden");
          if (tool.name.startsWith("ads.performance.") || tool.name === "ads.audience.list") {
            const message = adsPerformanceDenial(fresh);
            console.error(`${tool.name}: denied`, {
              reason: message,
              organizationId: fresh?.organizationId ?? ctx.organizationId,
              userId: fresh?.userId ?? ctx.userId,
            });
            return {
              isError: true as const,
              content: [{ type: "text" as const, text: message }],
            };
          }
          return forbidden();
        }
        try {
          const body = await runTool(tool.name, fresh, (args ?? {}) as ToolArgs, deps, claims);
          const stamped = tool.mutates ? stampOrganization(body, fresh) : body;
          await noteCall(deps, fresh, tool.name, "ok");
          // A tool that returns pictures (footage.scenes.view, catalog photo views) sends its content blocks as they are.
          if (isMcpContentResult(stamped)) return { content: stamped.mcpContent };
          return { content: [{ type: "text" as const, text: JSON.stringify(stamped) }] };
        } catch (error) {
          await noteCall(deps, fresh, tool.name, "error");
          throw error;
        }
      },
    );
  }

  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    return await transport.handleRequest(request);
  } finally {
    await transport.close();
  }
}
