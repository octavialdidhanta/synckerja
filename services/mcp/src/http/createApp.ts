import { Hono } from "hono";
import type {
  ClaimApproveInput,
  ClaimApproveSaved,
  ClaimList,
  ClaimListFilter,
  ClaimUpsertInput,
  ClaimUpsertPreview,
  ClaimUpsertSaved,
  ClaimUseInput,
  ThinkingClaim,
} from "../db/claims";
import { cors } from "hono/cors";
import type { RenderDraftRow, RenderDraftSaved, RenderJobDetail, RenderJobPreview, RenderJobSaved, RenderJobsList, RenderPlanStatus } from "../db/render";
import type { McpServiceConfig } from "../config";
import { MEDIA_UPLOAD_CHUNK_BYTES, uploadNextStep } from "../tools/content/mediaUpload";
import type { VoiceDownloadResponse } from "../db/briefVoice";
import type { McpAuthContext } from "../authz/context";
import { AuthzError } from "../authz/errors";
import type { ContentPlanRow } from "../db/listContentPlans";
import type { ContentBriefDetail, ContentBriefRecord, ContentBriefWrite, ContentCatalogRow } from "../db/contentBriefs";
import type { LeadMagnetDeliveryResult, LeadMagnetDraft } from "../db/leadMagnet";
import type {
  ThinkingChain,
  ThinkingCheckResult,
  ThinkingIdeaRow,
  ThinkingMasterRow,
  ThinkingPlanResult,
  ThinkingTree,
} from "../db/thinkingLab";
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
import type { ThinkingScriptDraft } from "../tools/thinking/scriptInput";
import type { CrmLeadRow, OkrCycleRow, OkrDepartmentRow, OkrObjectiveListRow, OkrObjectiveRow } from "../db/phase1Reads";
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
  TaskObjectiveLink,
  TaskRecord,
  TaskStepCompletionRecord,
  TaskStepRecord,
  TaskStepRow,
  TaskSubstepRecord,
  TaskSubstepRow,
  TaskSummary,
  UpdateTaskInput,
  WorkloadRow,
} from "../db/dailyTasks";
import type {
  FootageBanInput,
  FootageBanPreview,
  FootageBanSaved,
  FootageBansResult,
  FootageClip,
  FootageClipUpsertInput,
  FootageClipCreateInput,
  FootageClipCreatePreview,
  FootageClipCreateSaved,
  FootageClipUpsertPreview,
  FootageClipUpsertSaved,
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
import type {
  CatalogAddress,
  CatalogLocation,
  CatalogLocationList,
  CatalogTalentList,
  CatalogPhotoSet,
  CatalogProduct,
  CatalogProductList,
  CatalogReferenceList,
  CatalogShotJobList,
  CatalogTextBlocks,
} from "../db/catalog";
import type { HabitCheckInput, HabitCheckResult, HabitDayRow } from "../db/habits";
import type { TaskStepImageRecord } from "../db/stepImages";
import { isAccessRevoked } from "../authz/toolGate";
import type { ToolCallOutcome } from "../db/toolGate";
import { handleMcpRequest } from "../mcp/handler";
import { beginAuthorization } from "../oauth/authorize";
import { registerClient } from "../oauth/clients";
import { completeConsent } from "../oauth/consent";
import { authorizationServerMetadata, protectedResourceMetadata } from "../oauth/discovery";
import { OAuthError } from "../oauth/errors";
import type { GrantStore } from "../oauth/store";
import { exchangeToken } from "../oauth/token";
import { verifyAccessToken, type AccessClaims } from "../oauth/tokens";
import type { SchedulePlanResult } from "../tools/content/plansSchedule";
import { signConfirmation, verifyConfirmation } from "../tools/inventory/confirmation";
import { signContentConfirmation, verifyContentConfirmation, type ContentPreviewStore } from "../tools/content/contentConfirmation";
import {
  signFootageConfirmation as signFootageToken,
  verifyFootageConfirmation as verifyFootageToken,
  type FootagePreviewLookup,
} from "../tools/footage/confirmation";

export type AppDeps = {
  config: McpServiceConfig;
  store: GrantStore;
  verifySupabaseUser: (jwt: string) => Promise<{ id: string } | null>;
  isActiveMember: (userId: string, organizationId: string) => Promise<boolean>;
  loadIdentity: (
    userId: string,
    organizationId: string,
  ) => Promise<{ profileId: string; employeeId: string | null } | null>;
  loadContext: (claims: AccessClaims) => Promise<McpAuthContext>;
  accessRevokedAt: (claims: AccessClaims) => Promise<string | null>;
  /** Keeps content previews server-side so confirm tokens stay short. Omitted: the token carries the payload. */
  contentPreviewStore?: ContentPreviewStore;
  /** Owner check for a footage confirm id. Omitted: a uuid confirm is refused; a signed token still verifies. */
  loadFootagePreview?: FootagePreviewLookup;
  takeToolSlot: (ctx: McpAuthContext) => Promise<{ allowed: boolean; recordDenial: boolean }>;
  recordToolCall: (ctx: McpAuthContext, toolName: string, outcome: ToolCallOutcome) => Promise<void>;
  switchOrganization: (ctx: McpAuthContext, organizationId: string) => Promise<void>;
  listContentPlans: (ctx: McpAuthContext) => Promise<ContentPlanRow[]>;
  listContentCalendar: (ctx: McpAuthContext, month: string | null) => Promise<ContentPlanRow[]>;
  listContentCatalog: (ctx: McpAuthContext) => Promise<ContentCatalogRow[]>;
  listContentPillarBalance: (ctx: McpAuthContext, month: string) => Promise<import("../db/contentPillars").PillarBalanceStored>;
  setContentPlanPillar: (ctx: McpAuthContext, input: { id: string; contentPillarId: string }) => Promise<import("../db/contentPillars").PlanPillarSet>;
  listOkrCycles: (ctx: McpAuthContext) => Promise<OkrCycleRow[]>;
  listOkrObjectives: (ctx: McpAuthContext, cycleId: string | null) => Promise<OkrObjectiveListRow[]>;
  listOkrDepartments: (ctx: McpAuthContext) => Promise<OkrDepartmentRow[]>;
  listCrmLeads: (ctx: McpAuthContext, status: string | null) => Promise<CrmLeadRow[]>;
  listInboxConversations: (
    ctx: McpAuthContext,
    query: import("../tools/inbox/inboxQuery").InboxConversationsQuery,
  ) => Promise<import("../tools/inbox/inboxQuery").InboxConversationRow[]>;
  listInboxMessages: (
    ctx: McpAuthContext,
    query: import("../tools/inbox/inboxQuery").InboxMessagesQuery,
  ) => Promise<import("../tools/inbox/inboxQuery").InboxMessageRow[]>;
  readInboxSummary: (
    ctx: McpAuthContext,
    query: import("../tools/inbox/inboxQuery").InboxSummaryQuery,
  ) => Promise<import("../tools/inbox/inboxQuery").InboxSummaryRow[]>;
  readInboxCtwaAds?: (
    ctx: McpAuthContext,
    query: import("../tools/inbox/inboxQuery").InboxSummaryQuery,
  ) => Promise<import("../tools/inbox/inboxQuery").InboxCtwaAdRow[]>;
  readSocialComments: (
    ctx: McpAuthContext,
    query: import("../tools/comments/commentsQuery").CommentsQuery,
  ) => Promise<import("../tools/comments/commentsQuery").CommentsSource>;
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
  ) => Promise<import("../db/contentBriefs").ContentBriefCreated>;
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
    input: { id: string; title: string | null; postDate: string | null; brief: string | null },
  ) => Promise<ContentPlanRow>;
  setContentPlanDriveLink: (
    ctx: McpAuthContext,
    input: import("../tools/content/planDriveLink").SetPlanDriveLinkInput,
  ) => Promise<import("../tools/content/planDriveLink").SetPlanDriveLinkResult>;
  startMediaUpload: import("../tools/content/mediaUpload").StartMediaUpload;
  listMediaVersions: import("../tools/content/mediaUpload").ListMediaVersions;
  /** PUT/GET /uploads/<ticket>: one-time upload tickets from content.plans.media.upload.start. */
  putMediaUploadChunk: (
    ticket: string,
    contentRange: string | null,
    body: Uint8Array,
  ) => Promise<{ status: number; body: Record<string, unknown> }>;
  getMediaUploadStatus: (ticket: string) => Promise<{ status: number; body: Record<string, unknown> }>;
  /** GET /downloads/voice/<token>: 15-minute signed links from content.briefs.voice.get. */
  downloadVoiceClip: (token: string) => Promise<VoiceDownloadResponse>;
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
  listCatalogProducts: (ctx: McpAuthContext) => Promise<CatalogProductList>;
  getCatalogProduct: (ctx: McpAuthContext, address: CatalogAddress) => Promise<CatalogProduct>;
  getCatalogProductPhotos: (ctx: McpAuthContext, address: CatalogAddress) => Promise<CatalogPhotoSet>;
  getCatalogLocationPhotos: (ctx: McpAuthContext, address: CatalogAddress) => Promise<CatalogPhotoSet>;
  listCatalogTalents: (ctx: McpAuthContext) => Promise<CatalogTalentList>;
  getCatalogTalentPhotos: (ctx: McpAuthContext, address: CatalogAddress) => Promise<CatalogPhotoSet>;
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
  listCatalogLocations: (ctx: McpAuthContext) => Promise<CatalogLocationList>;
  getCatalogLocation: (ctx: McpAuthContext, address: CatalogAddress) => Promise<CatalogLocation>;
  getCatalogStyle: (ctx: McpAuthContext) => Promise<CatalogTextBlocks>;
  getClaimWords?: (ctx: McpAuthContext) => Promise<{ industry: string | null; claim_words: string[] }>;
  getCatalogPrompts: (ctx: McpAuthContext) => Promise<CatalogTextBlocks>;
  listCatalogReferences: (ctx: McpAuthContext) => Promise<CatalogReferenceList>;
  getCatalogReference: (ctx: McpAuthContext, id: string) => Promise<Record<string, unknown>>;
  listCatalogShotJobs: (ctx: McpAuthContext) => Promise<CatalogShotJobList>;
  getCatalogShotJob: (ctx: McpAuthContext, id: string) => Promise<Record<string, unknown>>;
  listIndustryTemplates: (ctx: McpAuthContext) => Promise<unknown>;
  getCatalogSettings: (ctx: McpAuthContext) => Promise<unknown>;
  applyIndustryTemplate: (ctx: McpAuthContext, code: string) => Promise<unknown>;
  listCatalogClaims: (ctx: McpAuthContext, filter: ClaimListFilter) => Promise<ClaimList>;
  previewCatalogClaimUpsert: (ctx: McpAuthContext, input: ClaimUpsertInput) => Promise<ClaimUpsertPreview>;
  applyCatalogClaimUpsert: (ctx: McpAuthContext, previewId: string) => Promise<ClaimUpsertSaved>;
  approveCatalogClaim: (ctx: McpAuthContext, input: ClaimApproveInput) => Promise<ClaimApproveSaved>;
  logCatalogClaimUses: (ctx: McpAuthContext, input: ClaimUseInput) => Promise<unknown>;
  setThinkingClaimLinks: (
    ctx: McpAuthContext,
    input: { target: "angle" | "master"; target_id: string; codes: string[] },
  ) => Promise<{ claims: ThinkingClaim[]; unknown_codes: string[] }>;
  thinkingChainClaims: (
    ctx: McpAuthContext,
    input: { idea_id?: string; execution_id?: string },
  ) => Promise<{ idea_id: string; angle_id: string; master_thought_id: string | null; claims: ThinkingClaim[] }>;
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
  now?: () => Date;
};

function oauthError(error: OAuthError) {
  return Response.json(
    { error: error.code, error_description: error.message },
    { status: error.status },
  );
}

async function readParams(c: { req: { header: (name: string) => string | undefined; json: () => Promise<unknown>; parseBody: () => Promise<Record<string, unknown>> } }): Promise<Record<string, string>> {
  const contentType = c.req.header("content-type") || "";
  if (contentType.includes("application/json")) {
    const json = (await c.req.json().catch(() => ({}))) as Record<string, unknown>;
    const params: Record<string, string> = {};
    for (const [key, value] of Object.entries(json)) {
      if (typeof value === "string") params[key] = value;
    }
    return params;
  }
  const body = await c.req.parseBody();
  const params: Record<string, string> = {};
  for (const [key, value] of Object.entries(body)) {
    if (typeof value === "string") params[key] = value;
  }
  return params;
}

function allowedOrigins(config: McpServiceConfig): string[] {
  const origins = [config.officeOrigin];
  try {
    const url = new URL(config.publicUrl);
    const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
    if (local) {
      origins.push("http://localhost:6274", "http://127.0.0.1:6274");
    }
  } catch {
    /* publicUrl is validated before the server listens */
  }
  return origins;
}

function unauthorized(config: McpServiceConfig): Response {
  const metadataUrl = `${config.publicUrl}/.well-known/oauth-protected-resource`;
  return new Response(JSON.stringify({ error: "unauthorized" }), {
    status: 401,
    headers: {
      "Content-Type": "application/json",
      "WWW-Authenticate": `Bearer realm="synckerja", resource_metadata="${metadataUrl}"`,
    },
  });
}

export function createApp(deps: AppDeps) {
  const app = new Hono();
  const now = () => deps.now?.() ?? new Date();

  app.use(
    "*",
    cors({
      origin: allowedOrigins(deps.config),
      allowHeaders: ["Authorization", "Content-Type", "Accept", "Mcp-Protocol-Version", "Mcp-Session-Id"],
      exposeHeaders: ["WWW-Authenticate"],
      allowMethods: ["GET", "POST", "DELETE", "OPTIONS"],
    }),
  );

  app.get("/health", (c) =>
    c.json({
      ok: true,
      rev: "render-jobs-v1",
      tools: [
        "content.plans.media.upload.start",
        "content.plans.media.versions.list",
        "content.briefs.voice.get",
        "footage.search",
        "footage.get",
        "footage.bans.list",
        "footage.scenes.upsert_batch.preview",
        "footage.scenes.upsert_batch",
        "footage.usage.log.preview",
        "footage.usage.log",
        "footage.move.preview",
        "footage.move",
        "footage.ban.add.preview",
        "footage.ban.add",
        "footage.clips.upsert.preview",
        "footage.clips.upsert",
        "footage.clips.create.preview",
        "footage.clips.create",
        "render.jobs.draft",
        "render.jobs.create.preview",
        "render.jobs.create",
        "render.jobs.list",
        "render.jobs.get",
        "footage.delete.preview",
        "footage.delete",
        "footage.restore.preview",
        "footage.restore",
        "catalog.media.delete.preview",
        "catalog.media.delete",
        "catalog.media.restore.preview",
        "catalog.media.restore",
        "catalog.style.update.preview",
        "catalog.style.update",
        "catalog.reference.upsert.preview",
        "catalog.reference.upsert",
        "catalog.shotlist.upsert.preview",
        "catalog.shotlist.upsert",
        "catalog.products.list",
        "catalog.product.get",
        "catalog.locations.list",
        "catalog.location.get",
        "catalog.style.get",
        "catalog.prompts.get",
        "catalog.references.list",
        "catalog.reference.get",
        "catalog.shotlists.list",
        "catalog.shotlist.get",
        "catalog.industry.templates.list",
        "catalog.settings.get",
        "catalog.tags.list",
        "catalog.industry.apply",
      ],
    }),
  );

  app.get("/.well-known/oauth-protected-resource", (c) => c.json(protectedResourceMetadata(deps.config)));
  app.get("/.well-known/oauth-protected-resource/mcp", (c) => c.json(protectedResourceMetadata(deps.config)));
  app.get("/.well-known/oauth-authorization-server", (c) => c.json(authorizationServerMetadata(deps.config)));

  app.post("/register", async (c) => {
    try {
      const body = await c.req.json();
      const client = await registerClient(deps.store, body);
      return c.json(client, 201);
    } catch (error) {
      if (error instanceof OAuthError) return oauthError(error);
      throw error;
    }
  });

  app.get("/authorize", async (c) => {
    try {
      const location = await beginAuthorization(deps.config, deps.store, new URL(c.req.url).searchParams, now());
      return c.redirect(location, 302);
    } catch (error) {
      if (error instanceof OAuthError) return oauthError(error);
      throw error;
    }
  });

  app.post("/oauth/consent", async (c) => {
    const header = c.req.header("authorization") || "";
    const jwt = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
    if (!jwt) return c.json({ error: "unauthorized" }, 401);
    const user = await deps.verifySupabaseUser(jwt);
    if (!user) return c.json({ error: "unauthorized" }, 401);
    const body = (await c.req.json().catch(() => null)) as { request_id?: unknown; organization_id?: unknown } | null;
    if (!body || typeof body.request_id !== "string" || typeof body.organization_id !== "string") {
      return c.json({ error: "invalid_request" }, 400);
    }
    try {
      const result = await completeConsent(
        { requestId: body.request_id, userId: user.id, organizationId: body.organization_id },
        {
          store: deps.store,
          isActiveMember: deps.isActiveMember,
          loadIdentity: deps.loadIdentity,
          now,
        },
      );
      return c.json(result);
    } catch (error) {
      if (error instanceof OAuthError) return oauthError(error);
      throw error;
    }
  });

  app.post("/token", async (c) => {
    try {
      const params = await readParams(c);
      const tokens = await exchangeToken(deps.config, deps.store, params, now());
      return c.json({
        access_token: tokens.accessToken,
        token_type: "Bearer",
        expires_in: tokens.expiresIn,
        refresh_token: tokens.refreshToken,
        scope: tokens.scope,
      });
    } catch (error) {
      if (error instanceof OAuthError) return oauthError(error);
      throw error;
    }
  });

  // The ticket in the path is the credential (hashed in the DB, single version, expires in 6 hours).
  app.put("/uploads/:ticket", async (c) => {
    const declared = Number(c.req.header("content-length") ?? "0");
    if (declared > MEDIA_UPLOAD_CHUNK_BYTES) return c.json({ error: "chunk_too_large", next_step: uploadNextStep("chunk_too_large") }, 413);
    const buffer = new Uint8Array(await c.req.arrayBuffer());
    if (buffer.byteLength === 0) return c.json({ error: "empty_body", next_step: uploadNextStep("empty_body") }, 400);
    if (buffer.byteLength > MEDIA_UPLOAD_CHUNK_BYTES) return c.json({ error: "chunk_too_large", next_step: uploadNextStep("chunk_too_large") }, 413);
    const result = await deps.putMediaUploadChunk(c.req.param("ticket"), c.req.header("content-range") ?? null, buffer);
    return c.json(result.body, result.status as 200);
  });

  app.get("/uploads/:ticket", async (c) => {
    const result = await deps.getMediaUploadStatus(c.req.param("ticket"));
    return c.json(result.body, result.status as 200);
  });

  // The signed token in the path is the credential: one VO clip, 15 minutes, membership re-checked.
  app.get("/downloads/voice/:token", async (c) => {
    const result = await deps.downloadVoiceClip(c.req.param("token"));
    if (!("bytes" in result)) {
      c.header("Cache-Control", "no-store");
      return c.json(result.body, result.status as 404);
    }
    const safeName = result.fileName.replace(/[^A-Za-z0-9._-]/g, "_") || "vo.mp3";
    return new Response(result.bytes as Uint8Array<ArrayBuffer>, {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": String(result.bytes.byteLength),
        "Content-Disposition": `attachment; filename="${safeName}"`,
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "X-Content-Type-Options": "nosniff",
      },
    });
  });

  app.all("/mcp", async (c) => {
    const header = c.req.header("authorization") || "";
    const token = header.startsWith("Bearer ") ? header.slice("Bearer ".length).trim() : "";
    const claims = token ? await verifyAccessToken(deps.config, token) : null;
    if (!claims) return unauthorized(deps.config);
    try {
      const revokedAt = await deps.accessRevokedAt(claims);
      if (isAccessRevoked(claims.iat, revokedAt)) return unauthorized(deps.config);
    } catch {
      return unauthorized(deps.config);
    }
    try {
      return await handleMcpRequest(c.req.raw, claims, {
        ...deps,
        signInventoryConfirmation: (ctx, tool, payload) =>
          signConfirmation(deps.config.jwtSecret, ctx, tool, payload, now()),
        verifyInventoryConfirmation: (ctx, tool, confirmToken) =>
          verifyConfirmation(deps.config.jwtSecret, ctx, tool, confirmToken, now()),
        signContentConfirmation: (ctx, tool, payload) =>
          signContentConfirmation(deps.config.jwtSecret, ctx, tool, payload, now(), deps.contentPreviewStore),
        verifyContentConfirmation: (ctx, tool, confirmToken) =>
          verifyContentConfirmation(deps.config.jwtSecret, ctx, tool, confirmToken, now(), deps.contentPreviewStore),
        signFootageConfirmation: (ctx, tool, previewId, expiresAt) =>
          signFootageToken(deps.config.jwtSecret, ctx, tool, previewId, expiresAt),
        verifyFootageConfirmation: (ctx, tool, confirmToken) =>
          verifyFootageToken(deps.config.jwtSecret, ctx, tool, confirmToken, now(), deps.loadFootagePreview),
      });
    } catch (error) {
      if (error instanceof AuthzError) {
        return Response.json({ error: error.message }, { status: error.status });
      }
      throw error;
    }
  });

  return app;
}
