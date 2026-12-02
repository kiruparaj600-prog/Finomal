export type NavSection =
  | 'overview'
  | 'identity'
  | 'transactions'
  | 'smart-auth'
  | 'network-explorer'
  | 'mule-investigation'
  | 'pre-transfer'
  | 'threat-intel'
  | 'bank-collab'
  | 'investigation'
  | 'reports-audit'
  | 'testing';

export type UserRole = 'analyst' | 'supervisor' | 'admin';

export interface AuthUser {
  id: string;
  username: string;
  displayName: string;
  role: UserRole;
}

export interface AuthStatusResponse {
  claimed: boolean;
  envPasscodeConfigured: boolean;
  currentUser: AuthUser | null;
  dataMaskingActive: boolean;
}

export interface RiskWeights {
  identity: number;
  transaction: number;
  network: number;
  behavioural: number;
  threatIntel: number;
}

export interface AccountProfile {
  id: string;
  holderName: string;
  segment: string;
  meanAmount: number;
  stdAmount: number;
  usualHourStart: number;
  usualHourEnd: number;
  usualTypes: string[];
  homeRegion: string;
  flaggedIndicator: boolean;
  accountAgeDays: number;
}

export interface OverviewResponse {
  metrics: {
    totalTransactionsAnalyzed: number;
    needingReview: number;
    lowCount: number;
    mediumCount: number;
    highCount: number;
    suspiciousRelationships: number;
    identityAlerts: number;
    openCases: number;
  };
  weights: RiskWeights;
  recentAssessments: Array<{
    id: string;
    created_at: string;
    sender_id: string;
    receiver_id: string;
    amount: number;
    tx_type: string;
    overall_score: number;
    classification: 'LOW' | 'MEDIUM' | 'HIGH';
    recommended_action: string;
  }>;
  recentTransactions: Array<{
    id: string;
    created_at: string;
    sender_id: string;
    receiver_id: string;
    amount: number;
    tx_type: string;
    overall_score: number;
    classification: 'LOW' | 'MEDIUM' | 'HIGH';
  }>;
  dataMaskingActive: boolean;
}

export interface AssessmentResult {
  assessmentId: string;
  timestamp: string;
  senderId: string;
  receiverId: string;
  amount: number;
  txType: string;
  overallScore: number;
  classification: 'LOW' | 'MEDIUM' | 'HIGH';
  recommendedAction: string;
  investigationConfidence: number;
  componentScores: {
    identity: number;
    transaction: number;
    network: number;
    behavioural: number;
    threatIntel: number;
  };
  weights: RiskWeights;
  contributingIndicators: Array<{
    module: string;
    indicator: string;
    impactPoints: number;
    severity: 'low' | 'medium' | 'high';
    detail: string;
  }>;
  plainLanguageExplanation: string;
  policyDisclaimer: string;
  dataMaskingActive?: boolean;
  moduleDetails: {
    iip: {
      score: number;
      deviceFamiliarity: string;
      loginHour: number;
      usualWindow: string;
      ipGeoMismatch: boolean;
      failedLogins: number;
      sessionAnomaly: boolean;
      recommendedVerification: string;
    };
    sta: {
      score: number;
      zScore: number;
      senderMean: number;
      senderStd: number;
      txCount24h: number;
      newBeneficiary: boolean;
      nearThreshold: boolean;
    };
    amnd: {
      score: number;
      receiverNetworkScore: number;
      senderNetworkScore: number;
      fanInCount: number;
      rapidForwardingCount: number;
      chainDepth: number;
      proximityToFlagged: number | null;
      clusterDensity: number;
      investigationConfidence: number;
    };
    behavioural: {
      score: number;
      amountRatio: number;
      offHoursTransfer: boolean;
      sessionSpeedSec: number;
      unusualChannel: boolean;
    };
    cfti: {
      score: number;
      matchedIndicators: Array<{
        id: string;
        patternName: string;
        confidence: number;
        ageDays: number;
        sourceModule: string;
      }>;
      ppficMatches: Array<{
        pseudonymHash: string;
        banksContributing: string[];
        aggregatedConfidence: number;
      }>;
    };
  };
}

export interface GraphNodeSummary {
  id: string;
  holderName: string;
  segment: string;
  flaggedIndicator: boolean;
  inDegree: number;
  outDegree: number;
  networkScore: number;
  investigationConfidence: number;
  riskTier: 'LOW' | 'MEDIUM' | 'HIGH';
  suspiciousIndicators: string[];
  reasonsForInvestigation: string[];
  totalVolume: number;
}

export interface GraphEdge {
  id: string;
  senderId: string;
  receiverId: string;
  amount: number;
  txType: string;
  timestamp: string;
  overallScore: number;
  isSuspiciousLink: boolean;
}

export interface AccountNetworkAnalysis {
  accountId: string;
  holderName: string;
  segment: string;
  inDegree: number;
  outDegree: number;
  uniqueSenders: number;
  uniqueReceivers: number;
  totalInboundAmount: number;
  totalOutboundAmount: number;
  fanInScore: number;
  commonSourceCount: number;
  rapidForwardingEvents: Array<{
    inboundTxId: string;
    outboundTxId: string;
    fromAccount: string;
    toAccount: string;
    inboundAmount: number;
    outboundAmount: number;
    minutesDelta: number;
    retentionRatio: number;
  }>;
  chainDepth: number;
  proximityToFlagged: number | null;
  clusterDensity: number;
  networkScore: number;
  investigationConfidence: number;
  suspiciousIndicators: string[];
  reasonsForInvestigation: string[];
  connectedAccounts: Array<{
    accountId: string;
    holderName: string;
    direction: 'inbound' | 'outbound';
    amount: number;
    txCount: number;
    latestTimestamp: string;
    isSuspiciousLink: boolean;
  }>;
}
