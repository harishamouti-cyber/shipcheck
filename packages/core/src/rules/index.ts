import type { Rule } from "../types.js";
import { SCAN_001 } from "./shared/SCAN-001.js";
import { SEC_001 } from "./shared/SEC-001.js";
import { IOS_PLIST_001 } from "./ios/IOS-PLIST-001.js";
import { IOS_ICON_001 } from "./ios/IOS-ICON-001.js";
import { IOS_WEB_001 } from "./ios/IOS-WEB-001.js";
import { IOS_BUILD_001 } from "./ios/IOS-BUILD-001.js";
import { AND_MAN_001 } from "./android/AND-MAN-001.js";
import { AND_64BIT_001 } from "./android/AND-64BIT-001.js";
import { IOS_PERM_001 } from "./ios/IOS-PERM-001.js";
import { IOS_PERM_002 } from "./ios/IOS-PERM-002.js";
import { IOS_PRIV_001 } from "./ios/IOS-PRIV-001.js";
import { IOS_PRIV_002 } from "./ios/IOS-PRIV-002.js";
import { IOS_PRIV_003 } from "./ios/IOS-PRIV-003.js";
import { IOS_PRIV_005 } from "./ios/IOS-PRIV-005.js";
import { IOS_EXP_001 } from "./ios/IOS-EXP-001.js";
import { IOS_META_001 } from "./ios/IOS-META-001.js";
import { AND_SDK_001 } from "./android/AND-SDK-001.js";
import { AND_SDK_002 } from "./android/AND-SDK-002.js";
import { AND_FGS_001 } from "./android/AND-FGS-001.js";
import { AND_PERM_001 } from "./android/AND-PERM-001.js";
import { AND_BILL_001 } from "./android/AND-BILL-001.js";
import { AND_16KB_001 } from "./android/AND-16KB-001.js";
import { AND_DS_001 } from "./android/AND-DS-001.js";
import { IOS_PERM_003 } from "./ios/IOS-PERM-003.js";
import { IOS_PRIV_004 } from "./ios/IOS-PRIV-004.js";
import { IOS_ACCT_001 } from "./ios/IOS-ACCT-001.js";
import { IOS_LOGIN_001 } from "./ios/IOS-LOGIN-001.js";
import { IOS_AI_001 } from "./ios/IOS-AI-001.js";
import { AND_PERM_002 } from "./android/AND-PERM-002.js";
import { AND_AI_001 } from "./android/AND-AI-001.js";
import { MAC_SBX_001 } from "./mac/MAC-SBX-001.js";
import { MAC_SBX_002 } from "./mac/MAC-SBX-002.js";
import { MAC_SBX_003 } from "./mac/MAC-SBX-003.js";
import { MAC_SELF_001 } from "./mac/MAC-SELF-001.js";
import { MAC_CODE_001 } from "./mac/MAC-CODE-001.js";
import { MAC_UPD_001 } from "./mac/MAC-UPD-001.js";
import { MAC_SIGN_001 } from "./mac/MAC-SIGN-001.js";
import { MAC_LOGIN_001 } from "./mac/MAC-LOGIN-001.js";
import { MAC_META_001 } from "./mac/MAC-META-001.js";
import { MAC_DIST_001 } from "./mac/MAC-DIST-001.js";
import { MAC_DIST_002 } from "./mac/MAC-DIST-002.js";
import { MAC_DIST_003 } from "./mac/MAC-DIST-003.js";
import { IOS_SDK_001 } from "./ios/IOS-SDK-001.js";
import { IOS_DEMO_001 } from "./ios/IOS-DEMO-001.js";
import { IOS_PRIV_006 } from "./ios/IOS-PRIV-006.js";
import { IOS_IAP_001 } from "./ios/IOS-IAP-001.js";
import { IOS_BG_001 } from "./ios/IOS-BG-001.js";
import { IOS_UGC_001 } from "./ios/IOS-UGC-001.js";
import { AND_UGC_001 } from "./android/AND-UGC-001.js";
import { AND_ACCT_001 } from "./android/AND-ACCT-001.js";

export const BUILTIN_RULES: Rule[] = [
  SCAN_001, SEC_001,
  IOS_PERM_001, IOS_PERM_002, IOS_PERM_003, IOS_PRIV_001, IOS_PRIV_002, IOS_PRIV_003, IOS_PRIV_004, IOS_PRIV_005,
  IOS_ACCT_001, IOS_LOGIN_001, IOS_AI_001, IOS_EXP_001, IOS_META_001,
  IOS_SDK_001, IOS_DEMO_001, IOS_PRIV_006, IOS_IAP_001, IOS_BG_001, IOS_UGC_001,
  IOS_PLIST_001, IOS_ICON_001, IOS_WEB_001, IOS_BUILD_001,
  AND_SDK_001, AND_SDK_002, AND_FGS_001, AND_PERM_001, AND_PERM_002, AND_BILL_001, AND_16KB_001, AND_DS_001, AND_AI_001, AND_ACCT_001, AND_UGC_001, AND_MAN_001, AND_64BIT_001,
  MAC_SBX_001, MAC_SBX_002, MAC_SBX_003, MAC_SELF_001, MAC_CODE_001, MAC_UPD_001, MAC_SIGN_001, MAC_LOGIN_001, MAC_META_001, MAC_DIST_001, MAC_DIST_002, MAC_DIST_003,
];
