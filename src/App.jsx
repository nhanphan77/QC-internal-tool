import React, { useState, useEffect, useLayoutEffect, useRef, useMemo } from 'react';
import './App.css';

const GOOGLE_CLIENT_ID = "149310433677-4qv9hp52p00s4csq1eb1trj23nsiu945.apps.googleusercontent.com";
const ATLASSIAN_CLIENT_ID = "OULWq49W7enCX1cVWMFtRTlj2axvx0Ge";

const DEFAULT_SCOPES = [
    "Gameplay", "Specific UI", "Data", "Promotion",
    "Interruption", "Sound", "Tutorial/Trial", "Compatibility",
    "OBF", "Performance", "Betfail", "Ban & Maintainance",
    "Common Behaviour", "Betting History Auto-Delete",
    "RCT", "Happy Case", "Data (Min Payout)", "Regression Test", "Check Feedback", "Crosscheck"
];

const sortScopes = (list) => [...list].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));

const cleanStatusName = (s) => (s || '').trim().replace(/\s+/g, ' ').toUpperCase();

const normalizeReportTag = (tag) => {
    const upper = (tag || 'OTHERS').trim().toUpperCase();
    const compact = upper.replace(/\s+/g, '');
    if (['DEMO', 'TRIAL', 'DEMO&TRIAL'].includes(compact)) {
        return 'Demo&Trial';
    }
    return upper;
};

const extractAllTags = (summary) => {
    if (!summary) return ['OTHERS'];
    const matches = [...summary.matchAll(/\[([^\]]+)\]/g)]
        .map(m => m[1].trim().toUpperCase())
        .filter(Boolean);
    return matches.length > 0 ? Array.from(new Set(matches)) : ['OTHERS'];
};

const formatColumnList = (cols) => {
    if (!cols || cols.length === 0) return '';
    if (cols.length === 1) return cols[0];
    if (cols.length === 2) return `${cols[0]} and ${cols[1]}`;
    return `${cols.slice(0, -1).join(', ')} and ${cols[cols.length - 1]}`;
};

const extractDomain = (url) => {
    try {
        return new URL(url).hostname.split('.')[0];
    } catch {
        return '';
    }
};

const getFilterBadgeClass = (active, total) => {
    if (total === 0) return 'bg-sky-50 text-slate-400 border-sky-100';
    if (active === 0) return 'bg-rose-50 text-rose-600 border-rose-200';
    return 'bg-sky-100/80 text-sky-800 border-sky-200';
};

const formatGameVersionStr = (raw) =>
    (raw || '')
        .trim()
        .split('/')
        .map(v => v.trim())
        .filter(Boolean)
        .map(v => (v.toLowerCase().startsWith('v') ? 'v' + v.slice(1) : 'v' + v))
        .join('/');

const assembleReport = (sections) => {
    if (!sections || sections.length === 0) return '';
    const header = sections.find(s => s.id === 'header')?.content?.trim() || '';
    const summary = sections.find(s => s.id === 'summary')?.content?.trim() || '';
    const tickets = sections.find(s => s.id === 'tickets')?.content?.trim() || '';
    const notes = sections.find(s => s.id === 'notes')?.content?.trim() || '';

    let out = `${header}\n\`\`\`\n——————————————————\n${summary}\n——————————————————\n`;
    if (tickets) {
        out += `${tickets}\n——————————————————\n`;
    }
    out += `${notes}\n\`\`\`\nQC sends the report today!`;
    return out.trim().replace(/\.00%/g, '%');
};

const getSavedSessionState = () => {
    try {
        const raw = localStorage.getItem('last_session_state');
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
};

const TC_STOP_WORDS = new Set([
    'tc', 'tcs', 'testcase', 'testcases', 'test', 'case', 'cases',
    'checklist', 'sheet', 'file', 'copy', 'of', 'on', 'the', 'and',
    'for', 'in', 'to', 'with', 'game', 'qc', 'qa'
]);

const TC_SYNONYMS = {
    cb: ['common', 'behaviour', 'behavior'],
    behaviour: ['behavior'],
    behavior: ['behaviour'],
    comp: ['compatibility'],
    compat: ['compatibility'],
    interrupt: ['interruption'],
    promo: ['promotion'],
    audio: ['sound'],
    sound: ['audio'],
    perf: ['performance'],
    maint: ['maintenance', 'maintainance'],
    maintenance: ['maintainance'],
    maintainance: ['maintenance'],
    demo: ['trial', 'tutorial'],
    trial: ['demo', 'tutorial'],
    tutorial: ['demo', 'trial'],
    happy: ['uat']
};

const PLATFORM_GROUPS = [
    ['webapp', 'iframe', 'app'],
    ['ios', 'android', 'pc'],
    ['safari', 'chrome']
];

const PLATFORM_KEYWORDS = new Set(['webapp', 'iframe', 'app', 'ios', 'android', 'pc', 'safari', 'chrome']);

const normalizeTcPhrase = (str) => (str || '').toLowerCase().replace(/\bspecific\s+ui\b/g, 'ui');

const tokenizeText = (str) => {
    return normalizeTcPhrase(str)
        .replace(/[^a-z0-9]+/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(Boolean);
};

const extractCoreTokens = (str) => {
    return tokenizeText(str).filter(t => !TC_STOP_WORDS.has(t) && !/^\d{4,}$/.test(t));
};

const expandTokens = (tokens) => {
    const set = new Set(tokens);
    tokens.forEach(t => {
        if (TC_SYNONYMS[t]) {
            TC_SYNONYMS[t].forEach(syn => set.add(syn));
        }
    });
    return set;
};

const isChangelogTab = (tabName) => {
    return (tabName || '').toLowerCase().replace(/\s+/g, '').includes('changelog');
};

const isRegressionTestName = (name) => {
    return (name || '').toLowerCase().replace(/[^a-z0-9]/g, '') === 'regressiontest';
};

const isMultiColumnTcFile = (fileName = '', tabName = '', tcName = '') => {
    const combined = `${fileName} ${tabName} ${tcName}`.toLowerCase();
    const compact = combined.replace(/[^a-z0-9]/g, '');
    const tokens = tokenizeText(combined);
    const tokenSet = new Set(tokens);
    return (
        compact.includes('common') ||
        tokenSet.has('cb') ||
        compact.includes('compat') ||
        tokenSet.has('comp') ||
        compact.includes('bettinghistory') ||
        compact.includes('bethistory') ||
        compact.includes('autodelete')
    );
};

const classifyTcStatusLabel = (rawLabel) => {
    const labelCell = (rawLabel || '').toString().trim().toLowerCase();
    if (!labelCell || labelCell.includes('total')) return '';
    if (labelCell === 'passed') return 'passed';
    if (labelCell === 'n/a' || labelCell === 'na') return 'na';
    if (labelCell === 'not tested' || labelCell === 'nottested') return 'notTested';
    if (labelCell.includes('warning')) return 'warning';
    if (labelCell === 'failed') return 'failed';
    if (labelCell === 'blocked') return 'blocked';
    if (labelCell.includes('incomplete') || labelCell.includes('in-complete')) return 'incomplete';
    return '';
};

const parseTcPctCell = (rawCell) => {
    const valCell = rawCell ? rawCell.toString().trim() : '';
    if (!/^[-+]?(?:\d+\.?\d*|\.\d+)\s*%$/.test(valCell)) return null;
    const cleanPct = valCell.replace('.00%', '%');
    const numVal = parseFloat(cleanPct);
    return isNaN(numVal) ? null : numVal;
};

const parseTcCountCell = (rawCell) => {
    const valCell = rawCell ? rawCell.toString().trim().replace(/,/g, '') : '';
    if (!/^\d+$/.test(valCell)) return null;
    const numVal = parseInt(valCell, 10);
    return isNaN(numVal) ? null : numVal;
};

const extractTcProfile = (str) => {
    const normalized = normalizeTcPhrase(str);
    const compact = normalized.replace(/[^a-z0-9]/g, '');
    const tokens = tokenizeText(str);
    const tokenSet = new Set(tokens);
    const hasToken = (t) => tokenSet.has(t);

    const categories = new Set();

    if (compact.includes('commonbehaviour') || compact.includes('commonbehavior') || hasToken('cb')) {
        categories.add('common_behaviour');
    }
    if (compact.includes('compatibility') || hasToken('compat') || hasToken('comp')) {
        categories.add('compatibility');
    }
    if (compact.includes('interruption') || hasToken('interrupt')) {
        categories.add('interruption');
    }
    if (hasToken('uat') || compact.includes('happycase') || hasToken('happy')) {
        categories.add('uat');
    }

    const isLogicUi = compact.includes('logicui') || (hasToken('logic') && hasToken('ui'));
    if (isLogicUi) {
        categories.add('logic_ui');
    } else {
        if (hasToken('logic')) categories.add('logic');
        if (hasToken('ui')) categories.add('ui');
    }

    if (hasToken('sound') || hasToken('audio')) categories.add('sound');
    if (hasToken('promotion') || hasToken('promo')) categories.add('promotion');
    if (hasToken('performance') || hasToken('perf')) categories.add('performance');
    if (compact.includes('betfail') || (hasToken('bet') && hasToken('fail'))) categories.add('betfail');
    if (hasToken('tutorial') || hasToken('trial') || hasToken('demo')) categories.add('tutorial_trial');
    if (hasToken('obf')) categories.add('obf');
    if (compact.includes('symbolmapping') || hasToken('symbol')) categories.add('symbol_mapping');
    if (hasToken('ban') || hasToken('maintainance') || hasToken('maintenance') || hasToken('maint')) categories.add('ban_maintenance');
    if (compact.includes('bettinghistory') || compact.includes('autodelete')) categories.add('betting_history');
    if (hasToken('data')) categories.add('data');
    if (hasToken('regression')) categories.add('regression');
    if (hasToken('feedback')) categories.add('feedback');
    if (hasToken('crosscheck')) categories.add('crosscheck');

    const hasWebapp = hasToken('webapp') || compact.includes('webapp') || (hasToken('web') && hasToken('app'));
    const hasApp = hasToken('app') && !hasWebapp;
    const hasIframe = hasToken('iframe');

    const hasIos = hasToken('ios');
    const hasAndroid = hasToken('android');
    const hasPc = hasToken('pc');

    const hasSafari = hasToken('safari');
    const hasChrome = hasToken('chrome');

    const hasPlatform = hasWebapp || hasApp || hasIframe || hasIos || hasAndroid || hasPc || hasSafari || hasChrome;

    return {
        categories,
        hasWebapp,
        hasApp,
        hasIframe,
        hasIos,
        hasAndroid,
        hasPc,
        hasSafari,
        hasChrome,
        hasPlatform
    };
};

const scoreProfilePair = (tcName, candidateText) => {
    const tc = extractTcProfile(tcName);
    const cand = extractTcProfile(candidateText);
    let bonus = 0;

    if (tc.categories.size > 0 && cand.categories.size > 0) {
        const hasCatMatch = Array.from(tc.categories).some(c => cand.categories.has(c));
        if (hasCatMatch) bonus += 25;
        else bonus -= 50;
    }

    if (tc.hasWebapp) {
        if (cand.hasWebapp) bonus += 15;
        else if (cand.hasApp || cand.hasIframe) bonus -= 30;
    } else if (tc.hasApp) {
        if (cand.hasApp) bonus += 15;
        else if (cand.hasWebapp || cand.hasIframe) bonus -= 30;
    } else if (tc.hasIframe) {
        if (cand.hasIframe) bonus += 15;
        else if (cand.hasWebapp || cand.hasApp) bonus -= 30;
    }

    if (tc.hasIos) {
        if (cand.hasIos) bonus += 15;
        else if (cand.hasAndroid || cand.hasPc) bonus -= 30;
    } else if (tc.hasAndroid) {
        if (cand.hasAndroid) bonus += 15;
        else if (cand.hasIos || cand.hasPc) bonus -= 30;
    } else if (tc.hasPc) {
        if (cand.hasPc) bonus += 15;
        else if (cand.hasIos || cand.hasAndroid) bonus -= 30;
    }

    if (tc.hasSafari) {
        if (cand.hasSafari) bonus += 15;
        else if (cand.hasChrome) bonus -= 30;
    } else if (tc.hasChrome) {
        if (cand.hasChrome) bonus += 15;
        else if (cand.hasSafari) bonus -= 30;
    }

    return bonus;
};

const hasPhraseBoundaryMatch = (haystack, needle) => {
    if (!haystack || !needle) return false;
    const escaped = needle.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`).test(haystack);
};

const scoreTextMatch = (tcName, candidateName) => {
    if (!tcName || !candidateName) return 0;
    const tcLower = normalizeTcPhrase(tcName).trim();
    const candLower = normalizeTcPhrase(candidateName).trim();
    const tcCore = extractCoreTokens(tcName);
    const candCore = extractCoreTokens(candidateName);
    if (tcCore.length === 0 || candCore.length === 0) return 0;

    const tcExpanded = expandTokens(tcCore);
    const candExpanded = expandTokens(candCore);

    let score = 0;

    if (tcLower === candLower) score += 25;
    else if (hasPhraseBoundaryMatch(candLower, tcLower) || hasPhraseBoundaryMatch(tcLower, candLower)) score += 12;

    let matchedCount = 0;
    tcCore.forEach(t => {
        if (candExpanded.has(t)) {
            score += 5;
            matchedCount++;
        } else if (
            t.length >= 4 &&
            !PLATFORM_KEYWORDS.has(t) &&
            candCore.some(c => !PLATFORM_KEYWORDS.has(c) && (c.includes(t) || t.includes(c)))
        ) {
            score += 2;
            matchedCount++;
        }
    });

    const extraCandTokens = candCore.filter(c => !tcExpanded.has(c));
    score -= Math.min(extraCandTokens.length * 0.15, 2);

    PLATFORM_GROUPS.forEach(group => {
        const tcPlats = group.filter(p => tcCore.includes(p));
        const candPlats = group.filter(p => candCore.includes(p));
        if (tcPlats.length > 0 && candPlats.length > 0) {
            const hasOverlap = tcPlats.some(p => candPlats.includes(p));
            if (hasOverlap) score += 4;
            else score -= 12;
        }
    });

    if (matchedCount === tcCore.length && tcCore.length > 0) {
        score += 6;
    }

    score += scoreProfilePair(tcName, candidateName);

    return score;
};

const rankFileMatches = (tcName, files) => {
    if (!tcName || !files || files.length === 0) return [];
    return files
        .map(file => ({
            file,
            score: scoreTextMatch(tcName, file.name)
        }))
        .sort((a, b) => b.score - a.score);
};

const findBestTabMatch = (tcName, tabs, fileName = '') => {
    if (!tabs || tabs.length === 0) return '';
    const nonChangelogTabs = tabs.filter(t => !isChangelogTab(t));
    if (nonChangelogTabs.length === 0) return tabs[0];
    if (nonChangelogTabs.length === 1) return nonChangelogTabs[0];

    let bestTab = '';
    let bestScore = 0;

    for (let i = 0; i < nonChangelogTabs.length; i++) {
        const tab = nonChangelogTabs[i];
        const tabScore = scoreTextMatch(tcName, tab);
        const pairBonus = fileName ? scoreProfilePair(tcName, `${fileName} ${tab}`) : 0;
        const totalScore = tabScore + pairBonus * 0.5;
        if (totalScore > bestScore) {
            bestScore = totalScore;
            bestTab = tab;
        }
    }

    return bestTab;
};

const getSavedTcMappings = () => {
    try {
        return JSON.parse(localStorage.getItem('tc_mapping_cache')) || {};
    } catch {
        return {};
    }
};

const saveTcMappingToCache = (projectKey, tcName, fileId, tabName) => {
    if (!projectKey || !tcName) return;
    const cache = getSavedTcMappings();
    const key = `${projectKey.trim().toUpperCase()}___${tcName.trim().toLowerCase()}`;
    cache[key] = { fileId: fileId || '', tabName: tabName || '' };
    localStorage.setItem('tc_mapping_cache', JSON.stringify(cache));
};

const SearchableDropdown = React.forwardRef(({ options, value, onChange, placeholder, isError, isMulti = false, allowCustom = false, wrapText = false }, ref) => {
    const [isOpen, setIsOpen] = useState(false);
    const [searchTerm, setSearchTerm] = useState('');
    const wrapperRef = useRef(null);

    useEffect(() => {
        const handleClickOutside = (event) => {
            if (wrapperRef.current && !wrapperRef.current.contains(event.target)) {
                setIsOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutside);
        return () => document.removeEventListener('mousedown', handleClickOutside);
    }, []);

    const filteredOptions = options
        .filter(opt =>
            (opt.label || opt).toString().toLowerCase().includes(searchTerm.toLowerCase())
        )
        .sort((a, b) => {
            if (!isMulti || !Array.isArray(value)) return 0;
            const valA = a.value !== undefined ? a.value : a;
            const valB = b.value !== undefined ? b.value : b;
            const aSelected = value.includes(valA) ? 1 : 0;
            const bSelected = value.includes(valB) ? 1 : 0;
            return bSelected - aSelected;
        });

    const selectedItems = isMulti && Array.isArray(value)
        ? value.map(v => {
            const opt = options.find(o => (o.value !== undefined ? o.value : o) === v);
            return { value: v, label: opt ? (opt.label || opt) : v };
        })
        : [];

    let displayLabel = placeholder;
    if (isMulti) {
        if (selectedItems.length > 0) {
            displayLabel = selectedItems.map(item => item.label).join(', ');
        }
    } else {
        const displayValue = options.find(opt => String(opt.value !== undefined ? opt.value : opt) === String(value));
        if (displayValue) displayLabel = (displayValue.label || displayValue);
        else if (value !== '' && value !== null && value !== undefined) displayLabel = String(value);
    }

    const handleSelect = (val) => {
        if (isMulti) {
            const newValue = Array.isArray(value) ? [...value] : [];
            if (newValue.includes(val)) {
                onChange(newValue.filter(v => v !== val));
            } else {
                onChange([...newValue, val]);
            }
        } else {
            onChange(val);
            setIsOpen(false);
        }
    };

    const trimmedSearch = searchTerm.trim();
    const exactMatchExists = options.some(opt => {
        const val = opt.value !== undefined ? opt.value : opt;
        return String(val).toLowerCase() === trimmedSearch.toLowerCase();
    });

    const hasValue = isMulti ? selectedItems.length > 0 : (value !== '' && value !== null && value !== undefined);

    return (
        <div ref={wrapperRef} className="relative w-full">
            <div
                ref={ref}
                tabIndex={0}
                title={String(displayLabel)}
                className={`min-h-[32px] px-2.5 py-1.5 bg-white border rounded-lg text-xs font-medium flex items-center justify-between gap-2 cursor-pointer transition-all ${hasValue ? 'text-slate-800 font-semibold' : 'text-slate-400'} ${isError ? 'border-rose-400 ring-2 ring-rose-500/15' : 'border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 outline-none'}`}
                onClick={() => { setIsOpen(!isOpen); setSearchTerm(''); }}
            >
                <span className={wrapText ? 'whitespace-normal break-words leading-snug text-left' : 'truncate'}>{displayLabel}</span>
                <span className="text-slate-400 text-[10px] shrink-0">▼</span>
            </div>
            {isOpen && (
                <div className="absolute z-50 w-full mt-1 bg-white border border-sky-200/80 rounded-xl shadow-lg shadow-sky-900/10 max-h-64 flex flex-col overflow-hidden">
                    <div className="p-1.5 border-b border-sky-100 bg-sky-50/70">
                        <input
                            type="text"
                            className="w-full px-2 py-1.5 bg-white border border-sky-200 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60"
                            placeholder={allowCustom ? "Search or type custom value..." : "Search..."}
                            value={searchTerm}
                            onChange={e => setSearchTerm(e.target.value)}
                            onKeyDown={e => {
                                if (e.key === 'Enter' && allowCustom && !isMulti && trimmedSearch) {
                                    e.preventDefault();
                                    handleSelect(trimmedSearch);
                                }
                            }}
                            autoFocus
                        />
                    </div>
                    <div className="overflow-y-auto py-1">
                        {allowCustom && !isMulti && trimmedSearch && !exactMatchExists && (
                            <div
                                className="px-3 py-1.5 text-xs font-semibold text-sky-700 bg-sky-50/70 hover:bg-sky-100/80 cursor-pointer transition-colors border-b border-sky-100 flex items-center gap-2"
                                onClick={() => handleSelect(trimmedSearch)}
                            >
                                <span className="truncate">Use &quot;{trimmedSearch}&quot;</span>
                            </div>
                        )}
                        {filteredOptions.length > 0 ? filteredOptions.map((opt, i) => {
                            const val = opt.value !== undefined ? opt.value : opt;
                            const lbl = opt.label !== undefined ? opt.label : opt;
                            const isSelected = isMulti ? (Array.isArray(value) && value.includes(val)) : (String(value) === String(val));
                            return (
                                <div
                                    key={i}
                                    title={String(lbl)}
                                    className={`px-3 py-1.5 text-xs font-medium hover:bg-sky-50/80 hover:text-sky-900 cursor-pointer transition-colors border-b border-sky-50 last:border-0 flex items-center gap-2 ${isSelected ? 'bg-sky-100/75 text-sky-800 font-semibold hover:bg-sky-100 hover:text-sky-900' : 'text-slate-700'}`}
                                    onClick={() => handleSelect(val)}
                                >
                                    {isMulti && (
                                        <input type="checkbox" checked={isSelected} readOnly className="rounded border-sky-300 text-sky-600 accent-sky-600 focus:ring-sky-400 shrink-0" />
                                    )}
                                    <span className={wrapText ? 'whitespace-normal break-words leading-snug' : 'truncate'}>{lbl}</span>
                                </div>
                            );
                        }) : (
                            !(allowCustom && !isMulti && trimmedSearch) && (
                                <div className="px-3 py-2.5 text-xs text-slate-400 text-center font-medium">No results found</div>
                            )
                        )}
                    </div>
                </div>
            )}
        </div>
    );
});

let refreshPromise = null;

const fetchBoardIdByProject = async (jiraCloudId, projectKey, fetchWithAuth) => {
    try {
        const res = await fetchWithAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/agile/1.0/board?projectKeyOrId=${projectKey}`, {
            headers: { 'Accept': 'application/json' }
        });
        if (res.ok) {
            const data = await res.json();
            if (data.values && data.values.length > 0) {
                return data.values[0].id;
            }
        }
    } catch (e) {
        console.warn("Could not fetch board id:", e);
    }
    return null;
};

export default function App() {
    const initialSession = useMemo(() => getSavedSessionState(), []);

    const [availableProjects, setAvailableProjects] = useState([]);
    const [availableSheetTabs, setAvailableSheetTabs] = useState(() => Array.isArray(initialSession.availableSheetTabs) ? initialSession.availableSheetTabs : []);
    const [workspaces, setWorkspaces] = useState(() => JSON.parse(localStorage.getItem('jira_workspaces')) || []);
    const [jiraToken, setJiraToken] = useState(() => localStorage.getItem('jira_access_token') || null);
    const [jiraRefreshToken, setJiraRefreshToken] = useState(() => localStorage.getItem('jira_refresh_token') || null);
    const [jiraCloudId, setJiraCloudId] = useState(() => localStorage.getItem('jira_cloud_id') || null);
    const [googleToken, setGoogleToken] = useState(() => localStorage.getItem('google_access_token') || null);

    const [authTrigger, setAuthTrigger] = useState(0);
    const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false);

    const [sheetName, setSheetName] = useState(() => initialSession.sheetName || '');
    const [sheetTabName, setSheetTabName] = useState(() => {
        if (!initialSession.sheetTabName) return [];
        return Array.isArray(initialSession.sheetTabName) ? initialSession.sheetTabName : [initialSession.sheetTabName].filter(Boolean);
    });
    const [dateReport, setDateReport] = useState(() => initialSession.dateReport || '');
    const [customReportName, setCustomReportName] = useState(() => initialSession.customReportName || '');
    const [qcNames, setQcNames] = useState(() => initialSession.qcNames || '');
    const [testingStatus, setTestingStatus] = useState(() => initialSession.testingStatus !== undefined ? initialSession.testingStatus : 'In-testing');

    const [gameVersions, setGameVersions] = useState(() => {
        if (Array.isArray(initialSession.gameVersions) && initialSession.gameVersions.length > 0) {
            return initialSession.gameVersions;
        }
        return [{
            label: '',
            version: initialSession.versionGame || '',
            date: initialSession.dateGame || ''
        }];
    });
    const [versionApp, setVersionApp] = useState(() => initialSession.versionApp || '');
    const [dateApp, setDateApp] = useState(() => initialSession.dateApp || '');
    const [cocosVersion, setCocosVersion] = useState(() => initialSession.cocosVersion || '');
    const [chkVersionGame, setChkVersionGame] = useState(() => initialSession.chkVersionGame !== false);
    const [chkGameEngine, setChkGameEngine] = useState(() => initialSession.chkGameEngine !== false);
    const [chkEnv, setChkEnv] = useState(() => initialSession.chkEnv !== false);

    const [chkIframe, setChkIframe] = useState(() => initialSession.chkIframe !== false);
    const [chkWebapp, setChkWebapp] = useState(() => !!initialSession.chkWebapp);
    const [chkApptek, setChkApptek] = useState(() => !!initialSession.chkApptek);
    const [chkPreprod, setChkPreprod] = useState(() => !!initialSession.chkPreprod);
    const [chkCustomIframe, setChkCustomIframe] = useState(() => !!initialSession.chkCustomIframe);
    const [linkShared, setLinkShared] = useState(() => initialSession.linkShared || '');
    const [linkPreprod, setLinkPreprod] = useState(() => initialSession.linkPreprod || '');

    const [chkCustomNote, setChkCustomNote] = useState(() => !!initialSession.chkCustomNote);
    const [customNotesData, setCustomNotesData] = useState(() => Array.isArray(initialSession.customNotes) ? initialSession.customNotes : []);
    const [customIframesData, setCustomIframesData] = useState(() => {
        if (initialSession.customIframesData === undefined) return '';
        return Array.isArray(initialSession.customIframesData) ? initialSession.customIframesData.join('\n') : initialSession.customIframesData;
    });

    const [customScopes, setCustomScopes] = useState(() => {
        if (Array.isArray(initialSession.customScopes)) {
            return Array.from(new Set(initialSession.customScopes.map(s => s.trim()).filter(Boolean)));
        }
        return [];
    });
    const scopesList = useMemo(() => {
        const cleanedCustom = customScopes.filter(
            c => !DEFAULT_SCOPES.some(d => d.toLowerCase() === c.toLowerCase())
        );
        return sortScopes(Array.from(new Set([...DEFAULT_SCOPES, ...cleanedCustom])));
    }, [customScopes]);
    const [checkedScopesMap, setCheckedScopesMap] = useState(() => {
        if (initialSession.checkedScopes) return initialSession.checkedScopes;
        const initMap = {};
        DEFAULT_SCOPES.forEach(s => { initMap[s] = false; });
        return initMap;
    });
    const [newScopeInput, setNewScopeInput] = useState('');

    const [jiraStatuses, setJiraStatuses] = useState(() => Array.isArray(initialSession.jiraStatusesList) ? Array.from(new Set(initialSession.jiraStatusesList.map(cleanStatusName))) : []);
    const [checkedJiraB, setCheckedJiraB] = useState(() => initialSession.checkedJiraStatuses_B || {});
    const [checkedJiraUnverified, setCheckedJiraUnverified] = useState(() => initialSession.checkedJiraStatuses_Unverified || {});
    const [checkedJiraPending, setCheckedJiraPending] = useState(() => initialSession.checkedJiraStatuses_Pending || {});

    const [jiraIssueTypesList, setJiraIssueTypesList] = useState(() => Array.isArray(initialSession.jiraIssueTypesList) ? initialSession.jiraIssueTypesList : []);
    const [checkedIssueTypesMap, setCheckedIssueTypesMap] = useState(() => initialSession.checkedIssueTypesMap || {});

    const [jiraTagsList, setJiraTagsList] = useState(() => Array.isArray(initialSession.jiraTagsList) ? initialSession.jiraTagsList : []);
    const [checkedJiraTagsMap, setCheckedJiraTagsMap] = useState(() => initialSession.checkedJiraTagsMap || {});
    const [scannedJiraIssues, setScannedJiraIssues] = useState(() => Array.isArray(initialSession.scannedJiraIssues) ? initialSession.scannedJiraIssues : []);

    const [jiraPrioritiesList, setJiraPrioritiesList] = useState(() => Array.isArray(initialSession.jiraPrioritiesList) ? initialSession.jiraPrioritiesList : []);
    const [checkedPrioritiesMap, setCheckedPrioritiesMap] = useState(() => initialSession.checkedPrioritiesMap || {});

    const [availableBoards, setAvailableBoards] = useState(() => Array.isArray(initialSession.availableBoards) ? initialSession.availableBoards : []);
    const [selectedBoardId, setSelectedBoardId] = useState(() => initialSession.selectedBoardId || '');

    const [epicOptions, setEpicOptions] = useState(() => Array.isArray(initialSession.epicOptions) ? initialSession.epicOptions : []);
    const [selectedEpicKey, setSelectedEpicKey] = useState(() => {
        if (!initialSession.selectedEpicKey) return [];
        return Array.isArray(initialSession.selectedEpicKey) ? initialSession.selectedEpicKey : [initialSession.selectedEpicKey].filter(Boolean);
    });
    const [epicTasksList, setEpicTasksList] = useState(() => Array.isArray(initialSession.epicTasksList) ? initialSession.epicTasksList : []);
    const [selectedTaskKey, setSelectedTaskKey] = useState(() => {
        if (!initialSession.selectedTaskKey) return [];
        return Array.isArray(initialSession.selectedTaskKey) ? initialSession.selectedTaskKey : [initialSession.selectedTaskKey].filter(Boolean);
    });
    const [isLoadingEpics, setIsLoadingEpics] = useState(false);
    const [isLoadingTasks, setIsLoadingTasks] = useState(false);

    const [inProgressTcs, setInProgressTcs] = useState(() => Array.isArray(initialSession.inProgressTcs) ? initialSession.inProgressTcs : []);
    const [driveFolderFiles, setDriveFolderFiles] = useState(() => Array.isArray(initialSession.driveFolderFiles) ? initialSession.driveFolderFiles : []);
    const [driveFileTabsMap, setDriveFileTabsMap] = useState(() => initialSession.driveFileTabsMap || {});
    const [isLoadingTcsMapping, setIsLoadingTcsMapping] = useState(false);
    const [isTcMappingModalOpen, setIsTcMappingModalOpen] = useState(false);
    const [tcMappingFilter, setTcMappingFilter] = useState('all');
    const [tcMappingSearch, setTcMappingSearch] = useState('');

    const [reportSections, setReportSections] = useState(() => Array.isArray(initialSession.reportSections) ? initialSession.reportSections : []);
    const [editingSectionId, setEditingSectionId] = useState(null);
    const [toasts, setToasts] = useState([]);

    const [formErrors, setFormErrors] = useState([]);
    const [isGenerating, setIsGenerating] = useState(false);

    const projectKeyRef = useRef(null);
    const qcTeamRef = useRef(null);
    const gameVersionRef = useRef(null);
    const cocosVersionRef = useRef(null);
    const appVersionRef = useRef(null);
    const sheetTabNameRef = useRef(null);
    const boardIdRef = useRef(null);
    const reportNameRef = useRef(null);
    const workspaceDropdownRef = useRef(null);
    const taskKeyRef = useRef(null);
    const platformsRef = useRef(null);
    const scopesRef = useRef(null);
    const jiraStatusesRef = useRef(null);
    const issueTypesRef = useRef(null);
    const prioritiesRef = useRef(null);
    const jiraTagsRef = useRef(null);

    const syncTimeoutRef = useRef(null);
    const isGeneratingRef = useRef(false);
    const previewTextareaRef = useRef(null);
    const siteHeaderRef = useRef(null);
    const previewHeaderRef = useRef(null);
    const previewBodyRef = useRef(null);

    const [headerHeight, setHeaderHeight] = useState(49);
    const [isPreviewTall, setIsPreviewTall] = useState(false);

    const outputReport = useMemo(() => assembleReport(reportSections), [reportSections]);
    const hasEditedSections = useMemo(
        () => reportSections.some(s => s.content !== s.original),
        [reportSections]
    );

    const handleSectionContentChange = (id, newContent) => {
        setReportSections(prev => prev.map(s => s.id === id ? { ...s, content: newContent } : s));
    };

    const handleResetSection = (id) => {
        setReportSections(prev => prev.map(s => s.id === id ? { ...s, content: s.original } : s));
    };

    const handleResetAllSections = () => {
        setReportSections(prev => prev.map(s => ({ ...s, content: s.original })));
        setEditingSectionId(null);
    };

    useEffect(() => {
        const handleClickOutsideWorkspace = (event) => {
            if (workspaceDropdownRef.current && !workspaceDropdownRef.current.contains(event.target)) {
                setIsWorkspaceOpen(false);
            }
        };
        document.addEventListener('mousedown', handleClickOutsideWorkspace);
        return () => document.removeEventListener('mousedown', handleClickOutsideWorkspace);
    }, []);

    useEffect(() => {
        isGeneratingRef.current = isGenerating;
    }, [isGenerating]);

    useLayoutEffect(() => {
        if (!editingSectionId) return;
        const resize = () => {
            const el = previewTextareaRef.current;
            if (!el) return;
            const prevScrollX = window.scrollX;
            const prevScrollY = window.scrollY;
            el.style.height = 'auto';
            const computed = window.getComputedStyle(el);
            const borderY = (parseFloat(computed.borderTopWidth) || 0) + (parseFloat(computed.borderBottomWidth) || 0);
            el.style.height = `${el.scrollHeight + borderY + 2}px`;
            if (window.scrollX !== prevScrollX || window.scrollY !== prevScrollY) {
                window.scrollTo({ left: prevScrollX, top: prevScrollY, behavior: 'instant' });
            }
        };
        resize();
        window.addEventListener('resize', resize);
        return () => window.removeEventListener('resize', resize);
    }, [editingSectionId, reportSections]);

    useLayoutEffect(() => {
        const measure = () => {
            const hHeight = siteHeaderRef.current ? Math.ceil(siteHeaderRef.current.getBoundingClientRect().height) : 49;
            setHeaderHeight(prev => (prev === hHeight ? prev : hHeight));

            const pHeaderH = previewHeaderRef.current ? previewHeaderRef.current.offsetHeight : 0;
            const pBodyH = previewBodyRef.current ? previewBodyRef.current.offsetHeight : 0;
            const naturalCardH = pHeaderH + pBodyH + 2;
            const availableH = window.innerHeight - (hHeight + 16) - 16;
            const tall = naturalCardH > availableH;
            setIsPreviewTall(prev => (prev === tall ? prev : tall));
        };

        measure();
        const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
        if (observer) {
            if (siteHeaderRef.current) observer.observe(siteHeaderRef.current);
            if (previewHeaderRef.current) observer.observe(previewHeaderRef.current);
            if (previewBodyRef.current) observer.observe(previewBodyRef.current);
        }
        window.addEventListener('resize', measure);
        return () => {
            if (observer) observer.disconnect();
            window.removeEventListener('resize', measure);
        };
    }, [reportSections, editingSectionId, workspaces.length, jiraToken]);

    useEffect(() => {
        if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
            return;
        }

        const extractScriptSignature = (htmlText) => {
            const matches = htmlText.match(/<script[^>]+src="([^"]+)"/g) || [];
            return matches.sort().join('|');
        };

        let currentSignature = null;

        const fetchSignature = async () => {
            try {
                const res = await fetch(`${window.location.pathname}?_v=${Date.now()}`, {
                    cache: 'no-store',
                    headers: { 'Cache-Control': 'no-cache' }
                });
                if (!res.ok) return null;
                const html = await res.text();
                return extractScriptSignature(html) || null;
            } catch {
                return null;
            }
        };

        fetchSignature().then((sig) => {
            if (sig) currentSignature = sig;
        });

        const handleVisibilityChange = async () => {
            if (document.visibilityState !== 'visible') return;
            if (isGeneratingRef.current) return;
            if (new URLSearchParams(window.location.search).get('code')) return;

            const latestSignature = await fetchSignature();
            if (!latestSignature) return;

            if (!currentSignature) {
                currentSignature = latestSignature;
                return;
            }

            if (latestSignature !== currentSignature) {
                const lastReloadedSig = sessionStorage.getItem('last_reloaded_sig');
                if (lastReloadedSig !== latestSignature) {
                    sessionStorage.setItem('last_reloaded_sig', latestSignature);
                    window.location.reload();
                }
            }
        };

        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            document.removeEventListener('visibilitychange', handleVisibilityChange);
        };
    }, []);

    const showToast = (message, type) => {
        const id = Date.now() + Math.random();
        setToasts(prev => [...prev.filter(t => t.type !== 'loading'), { id, message, type }]);
        if (type !== 'loading') {
            setTimeout(() => {
                setToasts(prev => prev.filter(t => t.id !== id));
            }, 5000);
        }
    };

    const hideLoadingToast = () => {
        setToasts(prev => prev.filter(t => t.type !== 'loading'));
    };

    const handleJiraDisconnect = () => {
        localStorage.removeItem('jira_access_token');
        localStorage.removeItem('jira_refresh_token');
        localStorage.removeItem('jira_cloud_id');
        setJiraToken(null);
        setJiraRefreshToken(null);
        setJiraCloudId(null);
        setAvailableProjects([]);
        setAvailableBoards([]);
        setEpicOptions([]);
        setEpicTasksList([]);
        setJiraStatuses([]);
        setCheckedJiraB({});
        setCheckedJiraUnverified({});
        setCheckedJiraPending({});
        setJiraIssueTypesList([]);
        setCheckedIssueTypesMap({});
        setJiraPrioritiesList([]);
        setCheckedPrioritiesMap({});
        setJiraTagsList([]);
        setCheckedJiraTagsMap({});
        setScannedJiraIssues([]);
        setIsWorkspaceOpen(false);
        showToast("Disconnected Jira.", 'success');
    };

    const refreshJiraToken = async () => {
        if (refreshPromise) return refreshPromise;

        refreshPromise = (async () => {
            try {
                const storedRefreshToken = localStorage.getItem('jira_refresh_token');
                if (!storedRefreshToken) throw new Error("No refresh token available");
                const res = await fetch('/api/jira-refresh', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ refreshToken: storedRefreshToken })
                });
                const data = await res.json();
                if (!res.ok || data.error) throw new Error(data.error || 'Failed to refresh token');

                setJiraToken(data.access_token);
                setJiraRefreshToken(data.refresh_token);
                localStorage.setItem('jira_access_token', data.access_token);
                localStorage.setItem('jira_refresh_token', data.refresh_token);

                return data.access_token;
            } finally {
                refreshPromise = null;
            }
        })();

        return refreshPromise;
    };

    const fetchWithJiraAuth = async (url, options = {}) => {
        let currentToken = localStorage.getItem('jira_access_token');
        let res = await fetch(url, {
            ...options,
            headers: { ...options.headers, 'Authorization': `Bearer ${currentToken}` }
        });
        if (res.status === 401) {
            try {
                currentToken = await refreshJiraToken();
                res = await fetch(url, {
                    ...options,
                    headers: { ...options.headers, 'Authorization': `Bearer ${currentToken}` }
                });
            } catch (err) {
                handleJiraDisconnect();
                throw new Error("Jira session expired. Please Connect SSO again.");
            }
        }
        return res;
    };

    useEffect(() => {
        const currentToken = localStorage.getItem('jira_access_token');
        if (currentToken && jiraCloudId) {
            fetchWithJiraAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/api/2/project`, { headers: { 'Accept': 'application/json' } })
                .then(res => {
                    if (!res.ok) throw new Error("Failed");
                    return res.json();
                })
                .then(data => {
                    if (Array.isArray(data)) {
                        setAvailableProjects(data.map(p => ({ value: p.key, label: `${p.key} - ${p.name}` })));
                    }
                })
                .catch(e => console.error("Failed to load projects", e));
        } else {
            setAvailableProjects([]);
        }
    }, [jiraCloudId, authTrigger]);

    const registerIssueTypes = (newTypes) => {
        if (!newTypes || newTypes.length === 0) return;
        const formatted = Array.from(new Set(newTypes.map(t => t.trim()).filter(Boolean)));

        setJiraIssueTypesList(prev => Array.from(new Set([...prev, ...formatted])).sort());

        setCheckedIssueTypesMap(prev => {
            const next = { ...prev };
            formatted.forEach(t => {
                if (next[t] === undefined) {
                    next[t] = false;
                }
            });
            return next;
        });
    };

    const registerPriorities = (newPriorities) => {
        if (!newPriorities || newPriorities.length === 0) return;
        const formatted = Array.from(new Set(newPriorities.map(p => p.trim()).filter(Boolean)));

        setJiraPrioritiesList(prev => Array.from(new Set([...prev, ...formatted])));

        setCheckedPrioritiesMap(prev => {
            const next = { ...prev };
            formatted.forEach(p => {
                if (next[p] === undefined) next[p] = false;
            });
            return next;
        });
    };

    const registerStatusesToFilters = (newStatuses) => {
        if (!newStatuses || newStatuses.length === 0) return;

        const formattedNew = Array.from(new Set(newStatuses.map(cleanStatusName).filter(Boolean)));

        setJiraStatuses(prev => {
            const existingClean = prev.map(cleanStatusName);
            return Array.from(new Set([...existingClean, ...formattedNew]));
        });

        const initFalse = (prev) => {
            const next = { ...prev };
            formattedNew.forEach(s => {
                if (next[s] === undefined) next[s] = false;
            });
            return next;
        };

        setCheckedJiraB(initFalse);
        setCheckedJiraUnverified(initFalse);
        setCheckedJiraPending(initFalse);
    };

    const registerTags = (newTags, replace = false) => {
        const formatted = Array.from(new Set((newTags || []).map(t => t.trim().toUpperCase()).filter(Boolean)));
        setJiraTagsList(prev => {
            let combined = replace ? formatted.sort() : Array.from(new Set([...prev, ...formatted])).sort();
            if (combined.includes('OTHERS')) {
                combined = ['OTHERS', ...combined.filter(t => t !== 'OTHERS')];
            }
            return combined;
        });
        setCheckedJiraTagsMap(prev => {
            const next = { ...prev };
            formatted.forEach(t => {
                if (next[t] === undefined) next[t] = false;
            });
            return next;
        });
    };

    const extractIssueMetadata = (items) => {
        return items.map(iss => {
            const status = cleanStatusName(iss.fields?.status?.name);
            const issueType = iss.fields?.issuetype?.name ? iss.fields.issuetype.name.trim() : 'Unknown';
            let priority = iss.fields?.priority?.name ? iss.fields.priority.name.trim() : 'Unknown';
            priority = priority.charAt(0).toUpperCase() + priority.slice(1).toLowerCase();

            const summary = iss.fields?.summary || '';
            const tags = extractAllTags(summary);

            return { status, issueType, priority, tags };
        });
    };

    const syncSubTaskMetadata = async (taskKeys) => {
        if (!taskKeys || taskKeys.length === 0 || !jiraCloudId) {
            setScannedJiraIssues([]);
            setJiraTagsList([]);
            return;
        }
        try {
            const keysJql = taskKeys.map(k => `"${k}"`).join(',');
            let allItems = [];
            let jHasMore = true;
            let currentToken = null;

            while (jHasMore) {
                const payload = {
                    jql: `parent in (${keysJql})`,
                    maxResults: 100,
                    fields: ["status", "summary", "priority", "issuetype"]
                };
                if (currentToken) payload.nextPageToken = currentToken;

                const res = await fetchWithJiraAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/api/3/search/jql`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                    body: JSON.stringify(payload)
                });

                if (res.ok) {
                    const data = await res.json();
                    const items = data.issues || data.values || [];
                    allItems.push(...items);
                    if (data.nextPageToken && items.length > 0) currentToken = data.nextPageToken;
                    else jHasMore = false;
                } else {
                    jHasMore = false;
                }
            }

            const metaList = extractIssueMetadata(allItems);
            setScannedJiraIssues(metaList);

            const foundStatuses = allItems.map(iss => iss.fields?.status?.name).filter(Boolean);
            if (foundStatuses.length > 0) registerStatusesToFilters(foundStatuses);

            const foundPriorities = allItems.map(iss => iss.fields?.priority?.name).filter(Boolean);
            if (foundPriorities.length > 0) registerPriorities(foundPriorities);

            const foundTypes = new Set();
            allItems.forEach(iss => {
                if (iss.fields?.issuetype?.name) foundTypes.add(iss.fields.issuetype.name);
            });
            if (foundTypes.size > 0) registerIssueTypes(Array.from(foundTypes));

            const foundTags = new Set();
            metaList.forEach(m => m.tags.forEach(t => foundTags.add(t)));
            registerTags(Array.from(foundTags), true);
        } catch (e) {
            console.warn("Could not scan sub-task metadata:", e);
        }
    };

    const syncEpicsForProject = async (projectKey) => {
        if (!jiraToken || !jiraCloudId || !projectKey) return;
        setIsLoadingEpics(true);
        try {
            const jql = `project = "${projectKey}" AND issuetype = Epic ORDER BY created DESC`;
            const res = await fetchWithJiraAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/api/3/search/jql`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify({ jql, maxResults: 150, fields: ["summary"] })
            });
            if (res.ok) {
                const data = await res.json();
                const epics = (data.issues || []).map(iss => ({
                    value: iss.key,
                    label: `${iss.fields?.summary || iss.key} (${iss.key})`
                }));
                setEpicOptions(epics);
            }
        } catch (err) {
            console.error("Error fetching epics:", err);
            showToast("Failed to load Epics: " + err.message, 'error');
        } finally {
            setIsLoadingEpics(false);
        }
    };

    const handleEpicSelect = async (epicKeys) => {
        setSelectedEpicKey(epicKeys);
        setSelectedTaskKey([]);
        setEpicTasksList([]);
        if (!epicKeys || epicKeys.length === 0 || !jiraCloudId) return;

        setIsLoadingTasks(true);
        showToast("Fetching Tasks for Epic...", 'loading');
        try {
            const keysJql = epicKeys.map(k => `"${k}"`).join(',');
            const jql = `(parent in (${keysJql}) OR "Epic Link" in (${keysJql})) AND issuetype in (Task, Story, Standard) ORDER BY created DESC`;
            const res = await fetchWithJiraAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/api/3/search/jql`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                body: JSON.stringify({ jql, maxResults: 100, fields: ["summary", "issuetype"] })
            });

            if (res.ok) {
                const data = await res.json();
                const tasks = (data.issues || []).map(iss => ({
                    value: iss.key,
                    label: `${iss.key} - ${iss.fields?.summary || ''}`,
                    summary: iss.fields?.summary || ''
                }));
                setEpicTasksList(tasks);

                const qcBugTasks = tasks.filter(t => {
                    const s = t.summary.toLowerCase();
                    return s.includes('[qc] bug list') || s.includes('[qc] bugs list');
                });
                if (qcBugTasks.length > 0) {
                    const keys = qcBugTasks.map(t => t.value);
                    setSelectedTaskKey(keys);
                    syncSubTaskMetadata(keys);
                } else {
                    setSelectedTaskKey([]);
                }
                hideLoadingToast();
                showToast("Loaded tasks for Epic successfully!", 'success');
            }
        } catch (err) {
            hideLoadingToast();
            showToast("Failed to load tasks for epic: " + err.message, 'error');
        } finally {
            setIsLoadingTasks(false);
        }
    };

    useEffect(() => {
        const handleAuth = async () => {
            const urlParams = new URLSearchParams(window.location.search);
            const code = urlParams.get('code');
            if (code) {
                showToast('Processing Jira SSO login...', 'loading');
                try {
                    const redirectUri = window.location.origin + window.location.pathname;
                    const res = await fetch('/api/jira-auth', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ code, redirectUri })
                    });
                    const data = await res.json();
                    if (!res.ok || data.error) throw new Error(data.error || 'Authentication failed');

                    const resourcesRes = await fetch('https://api.atlassian.com/oauth/token/accessible-resources', {
                        headers: {
                            'Authorization': `Bearer ${data.access_token}`,
                            'Accept': 'application/json'
                        }
                    });

                    if (!resourcesRes.ok) throw new Error('Failed to fetch accessible resources');
                    const resourcesData = await resourcesRes.json();

                    let prevWorkspaces = [];
                    try {
                        prevWorkspaces = JSON.parse(localStorage.getItem('jira_workspaces') || '[]');
                    } catch { }
                    const prevIds = new Set(prevWorkspaces.map(w => w.id));
                    const lastCloudId = localStorage.getItem('last_jira_cloud_id');

                    setWorkspaces(resourcesData);
                    localStorage.setItem('jira_workspaces', JSON.stringify(resourcesData));

                    if (resourcesData.length > 0) {
                        let chosenWorkspace = null;
                        if (resourcesData.length === 1) {
                            chosenWorkspace = resourcesData[0];
                        } else {
                            const newlyAdded = resourcesData.find(w => !prevIds.has(w.id));
                            if (newlyAdded) {
                                chosenWorkspace = newlyAdded;
                            } else if (lastCloudId && resourcesData.some(w => w.id === lastCloudId)) {
                                chosenWorkspace = resourcesData.find(w => w.id === lastCloudId);
                            } else {
                                const withBoardScope = resourcesData.find(w => Array.isArray(w.scopes) && w.scopes.includes('read:board-scope:jira-software'));
                                chosenWorkspace = withBoardScope || resourcesData[0];
                            }
                        }
                        setJiraCloudId(chosenWorkspace.id);
                        localStorage.setItem('jira_cloud_id', chosenWorkspace.id);
                        localStorage.setItem('last_jira_cloud_id', chosenWorkspace.id);
                    }

                    setJiraToken(data.access_token);
                    setJiraRefreshToken(data.refresh_token);
                    localStorage.setItem('jira_access_token', data.access_token);
                    localStorage.setItem('jira_refresh_token', data.refresh_token);

                    setAuthTrigger(prev => prev + 1);

                    window.history.replaceState({}, document.title, window.location.pathname);
                    hideLoadingToast();
                    showToast("Connected to Jira SSO successfully!", 'success');
                } catch (e) {
                    hideLoadingToast();
                    showToast("Jira Login Error: " + e.message, 'error');
                }
            }
        };
        handleAuth();
    }, []);

    useEffect(() => {
        const config = {
            sheetName, sheetTabName, dateReport, customReportName, gameVersions, versionApp, dateApp, cocosVersion,
            chkVersionGame, chkGameEngine, chkEnv,
            qcNames, testingStatus, chkCustomNote, customNotes: customNotesData, chkIframe, chkCustomIframe, customIframesData, chkWebapp, chkApptek, chkPreprod, linkShared, linkPreprod,
            customScopes, checkedScopes: checkedScopesMap,
            jiraIssueTypesList, checkedIssueTypesMap,
            jiraStatusesList: jiraStatuses, checkedJiraStatuses_B: checkedJiraB,
            checkedJiraStatuses_Unverified: checkedJiraUnverified, checkedJiraStatuses_Pending: checkedJiraPending,
            jiraTagsList, checkedJiraTagsMap, jiraPrioritiesList, checkedPrioritiesMap, availableSheetTabs,
            epicOptions, epicTasksList, selectedEpicKey, selectedTaskKey,
            availableBoards, selectedBoardId, scannedJiraIssues,
            inProgressTcs, driveFolderFiles, driveFileTabsMap, reportSections
        };
        try {
            localStorage.setItem('last_session_state', JSON.stringify(config));
        } catch (e) {
            console.warn("Could not persist session state:", e);
        }
    }, [
        sheetName, sheetTabName, dateReport, customReportName, gameVersions, versionApp, dateApp, cocosVersion,
        chkVersionGame, chkGameEngine, chkEnv,
        qcNames, testingStatus, chkCustomNote, customNotesData, chkIframe, chkCustomIframe, customIframesData, chkWebapp, chkApptek, chkPreprod, linkShared, linkPreprod,
        customScopes, checkedScopesMap, jiraIssueTypesList, checkedIssueTypesMap, jiraStatuses, checkedJiraB, checkedJiraUnverified, checkedJiraPending,
        jiraTagsList, checkedJiraTagsMap, jiraPrioritiesList, checkedPrioritiesMap, availableSheetTabs,
        epicOptions, epicTasksList, selectedEpicKey, selectedTaskKey,
        availableBoards, selectedBoardId, scannedJiraIssues,
        inProgressTcs, driveFolderFiles, driveFileTabsMap, reportSections
    ]);

    useEffect(() => {
        const key = sheetName.trim();
        if (!key || !jiraToken || !jiraCloudId) return;

        if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
        syncTimeoutRef.current = setTimeout(() => {
            fetchJiraStatuses(key, true);
            syncEpicsForProject(key);
        }, 700);

        return () => {
            if (syncTimeoutRef.current) clearTimeout(syncTimeoutRef.current);
        };
    }, [sheetName, jiraCloudId]);

    const initiateJiraSSO = () => {
        const redirectUri = encodeURIComponent(window.location.origin + window.location.pathname);
        const scope = encodeURIComponent("read:jira-work read:jira-user read:project:jira read:board-scope:jira-software offline_access");
        const authUrl = `https://auth.atlassian.com/authorize?audience=api.atlassian.com&client_id=${ATLASSIAN_CLIENT_ID}&scope=${scope}&redirect_uri=${redirectUri}&response_type=code&prompt=consent`;
        window.location.href = authUrl;
    };

    const getGoogleTokenAsync = async (forceRefresh = false) => {
        if (!forceRefresh && googleToken) return googleToken;
        return new Promise((resolve, reject) => {
            if (!window.google || !window.google.accounts) {
                reject(new Error("Google Identity SDK failed to load. Check internet connection."));
                return;
            }
            const client = window.google.accounts.oauth2.initTokenClient({
                client_id: GOOGLE_CLIENT_ID,
                scope: 'https://www.googleapis.com/auth/spreadsheets.readonly https://www.googleapis.com/auth/drive.metadata.readonly',
                callback: (response) => {
                    if (response.error) {
                        if (response.error === 'interaction_required') {
                            reject(new Error("Session expired. Please reload and click Generate again."));
                        } else {
                            reject(new Error("Google Login Error: " + response.error));
                        }
                    } else {
                        setGoogleToken(response.access_token);
                        localStorage.setItem('google_access_token', response.access_token);
                        resolve(response.access_token);
                    }
                },
            });
            if (forceRefresh) client.requestAccessToken({ prompt: '' });
            else client.requestAccessToken();
        });
    };

    const handleLoadTabs = async () => {
        try {
            showToast('Loading sheet tabs...', 'loading');
            let token = await getGoogleTokenAsync();
            const spreadsheetId = "1XF2bOLyXoVM3Py6qYBidSe1tcfOqMuuwg14wnLVf1lA";
            const sheetApiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}`;

            let res = await fetch(sheetApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });
            if (res.status === 401) {
                token = await getGoogleTokenAsync(true);
                res = await fetch(sheetApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });
            }
            if (!res.ok) throw new Error(`Google Sheets API Error: ${res.statusText}`);

            const data = await res.json();
            const tabs = data.sheets.map(s => s.properties.title);
            setAvailableSheetTabs(tabs);

            if (tabs.length > 0 && sheetTabName.length === 0) {
                setSheetTabName([tabs[0]]);
            }

            hideLoadingToast();
            showToast("Loaded tabs successfully!", 'success');
        } catch (error) {
            hideLoadingToast();
            showToast("Google Sheets Error: " + error.message, 'error');
        }
    };

    const fetchSpreadsheetsInFolder = async (folderUrl, token) => {
        const folderIdMatch = folderUrl.match(/(?:folders\/|d\/|id=)([a-zA-Z0-9-_]+)/);
        if (!folderIdMatch) return [];
        const folderId = folderIdMatch[1];
        const q = encodeURIComponent(`'${folderId}' in parents and mimeType='application/vnd.google-apps.spreadsheet' and trashed=false`);
        const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=files(id,name)&pageSize=100&supportsAllDrives=true&includeItemsFromAllDrives=true`;
        const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
        if (!res.ok) return [];
        const data = await res.json();
        return data.files || [];
    };

    const fetchTabsForSpreadsheet = async (spreadsheetId, token) => {
        const url = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=sheets.properties.title`;
        const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
        if (!res.ok) return [];
        const data = await res.json();
        return (data.sheets || []).map(s => s.properties.title);
    };

    const fetchTcBreakdownFromTab = async (fileId, tabName, token, isMultiCol = false) => {
        if (!fileId || !tabName) return { text: '', warning: '' };
        try {
            const url = `https://sheets.googleapis.com/v4/spreadsheets/${fileId}/values/'${encodeURIComponent(tabName)}'`;
            const res = await fetch(url, { headers: { 'Authorization': `Bearer ${token}` } });
            if (!res.ok) return { text: '', warning: '' };
            const data = await res.json();
            const rows = data.values || [];

            const passedParts = { passed: 0, na: 0, notTested: 0, warning: 0 };
            const passedCounts = { passed: 0, na: 0, notTested: 0, warning: 0 };
            let failedVal = 0;
            let blockedVal = 0;
            let inCompletedVal = 0;
            let failedCount = 0;
            let blockedCount = 0;
            let inCompletedCount = 0;
            let totalScannedPct = 0;
            let totalScannedCount = 0;
            const activePctOffsets = new Set();
            const validCountOffsets = new Set();

            for (let i = 0; i < rows.length; i++) {
                const row = rows[i];

                if (isMultiCol) {
                    const columnPairs = [
                        { countOffset: 1, pctOffset: 2 },
                        { countOffset: 3, pctOffset: 4 },
                        { countOffset: 5, pctOffset: 6 }
                    ];
                    for (let c = 0; c < row.length; c++) {
                        const statusKey = classifyTcStatusLabel(row[c]);
                        if (!statusKey) continue;

                        for (const { countOffset, pctOffset } of columnPairs) {
                            const pctVal = parseTcPctCell(row[c + pctOffset]);
                            if (pctVal === null) continue;

                            activePctOffsets.add(pctOffset);
                            totalScannedPct += pctVal;

                            if (statusKey === 'passed' || statusKey === 'na' || statusKey === 'notTested' || statusKey === 'warning') {
                                passedParts[statusKey] += pctVal;
                            } else if (statusKey === 'failed') {
                                failedVal += pctVal;
                            } else if (statusKey === 'blocked') {
                                blockedVal += pctVal;
                            } else if (statusKey === 'incomplete') {
                                inCompletedVal += pctVal;
                            }

                            const countVal = parseTcCountCell(row[c + countOffset]);
                            if (countVal !== null) {
                                validCountOffsets.add(countOffset);
                                totalScannedCount += countVal;

                                if (statusKey === 'passed' || statusKey === 'na' || statusKey === 'notTested' || statusKey === 'warning') {
                                    passedCounts[statusKey] += countVal;
                                } else if (statusKey === 'failed') {
                                    failedCount += countVal;
                                } else if (statusKey === 'blocked') {
                                    blockedCount += countVal;
                                } else if (statusKey === 'incomplete') {
                                    inCompletedCount += countVal;
                                }
                            }
                        }
                    }
                } else {
                    for (let j = 2; j < row.length; j++) {
                        const numVal = parseTcPctCell(row[j]);
                        if (numVal === null) continue;

                        const statusKey = classifyTcStatusLabel(row[j - 2]);
                        if (!statusKey) continue;

                        totalScannedPct += numVal;

                        if (statusKey === 'passed' || statusKey === 'na' || statusKey === 'notTested' || statusKey === 'warning') {
                            passedParts[statusKey] = numVal;
                        } else if (numVal !== 0) {
                            if (statusKey === 'failed') {
                                failedVal = numVal;
                            } else if (statusKey === 'blocked') {
                                blockedVal = numVal;
                            } else if (statusKey === 'incomplete') {
                                inCompletedVal = numVal;
                            }
                        }
                    }
                }
            }

            const divisor = isMultiCol ? (activePctOffsets.size || 1) : 1;
            const totalScannedRounded = Number((totalScannedPct / divisor).toFixed(2));
            const threshold = isMultiCol ? 99.9 : 100;
            const warning = totalScannedRounded < threshold
                ? `Total scanned % in TC file is ${totalScannedRounded}% (less than 100%)`
                : '';

            let totalPassed = 0;
            const canUseCounts =
                isMultiCol &&
                activePctOffsets.size > 0 &&
                validCountOffsets.size === activePctOffsets.size &&
                totalScannedCount > 0;

            if (canUseCounts) {
                const totalPassedCount = passedCounts.passed + passedCounts.na + passedCounts.notTested + passedCounts.warning;
                totalPassed = Number(((totalPassedCount / totalScannedCount) * 100).toFixed(2));
                failedVal = Number(((failedCount / totalScannedCount) * 100).toFixed(2));
                blockedVal = Number(((blockedCount / totalScannedCount) * 100).toFixed(2));
                inCompletedVal = Number(((inCompletedCount / totalScannedCount) * 100).toFixed(2));
            } else {
                totalPassed = Number(((passedParts.passed + passedParts.na + passedParts.notTested + passedParts.warning) / divisor).toFixed(2));
                failedVal = Number((failedVal / divisor).toFixed(2));
                blockedVal = Number((blockedVal / divisor).toFixed(2));
                inCompletedVal = Number((inCompletedVal / divisor).toFixed(2));
            }

            const totalKnown = Number((totalPassed + failedVal + blockedVal + inCompletedVal).toFixed(2));

            if (totalKnown > 0 && totalKnown < threshold && inCompletedVal === 0) {
                inCompletedVal = Number((100 - totalKnown).toFixed(2));
            }

            const stats = {
                Passed: totalPassed > 0 ? `${totalPassed}% Passed` : '',
                Failed: failedVal > 0 ? `${failedVal}% Failed` : '',
                Blocked: blockedVal > 0 ? `${blockedVal}% Blocked` : '',
                'In-completed': inCompletedVal > 0 ? `${inCompletedVal}% In-completed` : ''
            };

            const text = ['Passed', 'Failed', 'Blocked', 'In-completed']
                .map(key => stats[key])
                .filter(Boolean)
                .join(', ');

            return { text, warning };
        } catch {
            return { text: '', warning: '' };
        }
    };

    const resolveTcMappings = async (tcsList, folderLink, token, existingFiles = null, existingTabsMap = null, forceRefreshTabs = true) => {
        let files = existingFiles && existingFiles.length > 0 ? existingFiles : [];
        if (files.length === 0 && folderLink && folderLink.includes('drive.google.com')) {
            files = await fetchSpreadsheetsInFolder(folderLink, token);
            setDriveFolderFiles(files);
        }

        const savedCache = getSavedTcMappings();
        const projectKeyUpper = (sheetName || '').split(',')[0].trim().toUpperCase();
        const tabsCache = { ...(existingTabsMap || driveFileTabsMap) };
        const fileIdsToLoadTabs = new Set();

        const pendingDeepSearch = [];

        let resolved = tcsList.map((tc, index) => {
            const existingInState = inProgressTcs.find(
                item => item.name.trim().toLowerCase() === tc.name.trim().toLowerCase() && item.selectedFileId
            );
            const cacheKey = `${projectKeyUpper}___${tc.name.trim().toLowerCase()}`;
            const cached = savedCache[cacheKey];

            if (existingInState && files.some(f => f.id === existingInState.selectedFileId)) {
                fileIdsToLoadTabs.add(existingInState.selectedFileId);
                return { ...tc, selectedFileId: existingInState.selectedFileId, _preferredTab: existingInState.selectedTab || '' };
            }
            if (cached && cached.fileId && files.some(f => f.id === cached.fileId)) {
                fileIdsToLoadTabs.add(cached.fileId);
                return { ...tc, selectedFileId: cached.fileId, _preferredTab: cached.tabName || '' };
            }

            const ranked = rankFileMatches(tc.name, files);
            const top1 = ranked[0];
            const top2 = ranked[1];
            const tcProfile = extractTcProfile(tc.name);
            const isHighConfidence =
                !tcProfile.hasPlatform &&
                top1 &&
                top1.score >= 30 &&
                (!top2 || top1.score - top2.score >= 15);

            if (isHighConfidence) {
                fileIdsToLoadTabs.add(top1.file.id);
                return { ...tc, selectedFileId: top1.file.id, _preferredTab: '' };
            }

            const candidateFiles = files.length <= 12
                ? files
                : ranked.slice(0, 6).map(r => r.file);

            candidateFiles.forEach(f => fileIdsToLoadTabs.add(f.id));
            pendingDeepSearch.push({ index, tcName: tc.name, ranked, candidateFiles });

            return { ...tc, selectedFileId: top1 && top1.score > 0 ? top1.file.id : '', _preferredTab: '' };
        });

        for (const fileId of fileIdsToLoadTabs) {
            if (forceRefreshTabs || !tabsCache[fileId]) {
                const freshTabs = await fetchTabsForSpreadsheet(fileId, token);
                if (freshTabs.length > 0 || !tabsCache[fileId]) {
                    tabsCache[fileId] = freshTabs;
                }
            }
        }
        setDriveFileTabsMap(tabsCache);

        pendingDeepSearch.forEach(({ index, tcName, ranked, candidateFiles }) => {
            let bestFileId = '';
            let bestTab = '';
            let bestCombinedScore = 0;

            candidateFiles.forEach(file => {
                const fileScoreEntry = ranked.find(r => r.file.id === file.id);
                const fileScore = fileScoreEntry ? fileScoreEntry.score : 0;
                const tabs = (tabsCache[file.id] || []).filter(t => !isChangelogTab(t));

                if (tabs.length === 0) {
                    if (fileScore > bestCombinedScore) {
                        bestCombinedScore = fileScore;
                        bestFileId = file.id;
                        bestTab = '';
                    }
                    return;
                }

                tabs.forEach(tab => {
                    const tabScore = scoreTextMatch(tcName, tab);
                    const pairBonus = scoreProfilePair(tcName, `${file.name} ${tab}`);
                    const combinedScore = fileScore + tabScore * 1.5 + pairBonus;
                    if (combinedScore > bestCombinedScore && (fileScore > 0 || tabScore > 0 || pairBonus > 0)) {
                        bestCombinedScore = combinedScore;
                        bestFileId = file.id;
                        bestTab = tab;
                    }
                });
            });

            if (bestFileId) {
                resolved[index].selectedFileId = bestFileId;
                if (bestTab) resolved[index]._preferredTab = bestTab;
            }
        });

        resolved = resolved.map(tc => {
            const tabs = tabsCache[tc.selectedFileId] || [];
            const selectedFile = files.find(f => f.id === tc.selectedFileId);
            let matchedTab = '';
            if (tc._preferredTab && tabs.includes(tc._preferredTab)) {
                matchedTab = tc._preferredTab;
            } else {
                matchedTab = findBestTabMatch(tc.name, tabs, selectedFile ? selectedFile.name : '');
                if (tc._preferredTab && tabs.length > 0) {
                    saveTcMappingToCache(projectKeyUpper, tc.name, tc.selectedFileId, matchedTab);
                }
            }
            const { _preferredTab, ...cleanTc } = tc;
            return { ...cleanTc, selectedTab: matchedTab };
        });

        setInProgressTcs(resolved);
        return { resolved, files, tabsCache };
    };

    const handleLoadInProgressTcs = async () => {
        if (!sheetTabName || sheetTabName.length === 0) {
            showToast("Please select Sheet Tab Name first.", 'error');
            return;
        }
        setIsLoadingTcsMapping(true);
        showToast("Scanning In Progress / Failed TCs & Drive folder...", 'loading');

        try {
            let token = await getGoogleTokenAsync();
            const spreadsheetId = "1XF2bOLyXoVM3Py6qYBidSe1tcfOqMuuwg14wnLVf1lA";
            let folderLink = '';
            let foundTcs = [];

            for (const tabName of sheetTabName) {
                const sheetApiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/'${encodeURIComponent(tabName)}'`;
                let sheetRes = await fetch(sheetApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });
                if (sheetRes.status === 401) {
                    token = await getGoogleTokenAsync(true);
                    sheetRes = await fetch(sheetApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });
                }
                if (!sheetRes.ok) continue;

                const sheetData = await sheetRes.json();
                const rows = sheetData.values || [];

                if (!folderLink) {
                    const a1ApiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?ranges='${encodeURIComponent(tabName)}'!A1&fields=sheets.data.rowData.values(hyperlink,formattedValue,textFormatRuns,chipRuns)`;
                    const a1Res = await fetch(a1ApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });
                    if (a1Res.ok) {
                        const a1Data = await a1Res.json();
                        try {
                            const cell = a1Data.sheets[0].data[0].rowData[0].values[0];
                            if (cell.hyperlink) folderLink = cell.hyperlink;
                            else if (cell.chipRuns?.[0]?.chip?.richLinkProperties?.uri) folderLink = cell.chipRuns[0].chip.richLinkProperties.uri;
                            else if (cell.textFormatRuns?.find(r => r.format?.link?.uri)) folderLink = cell.textFormatRuns.find(r => r.format?.link?.uri).format.link.uri;
                            else folderLink = cell.formattedValue || '';
                            folderLink = folderLink.trim();
                        } catch { }
                    }
                }

                for (let i = 1; i < rows.length; i++) {
                    const row = rows[i];
                    const colA = row[0] ? row[0].toString().trim() : '';
                    const colB = row[1] ? row[1].toString().trim() : '';
                    let colE = row[4] ? row[4].toString().trim() : '';
                    const colG = row[6] ? row[6].toString().trim() : '';

                    if (colA && colB && colG) {
                        const isRegressionTest = isRegressionTestName(colA);
                        const colGLower = colG.toLowerCase();
                        const colGNormalized = colGLower.replace(/\s+/g, '');
                        const isFailed = colGLower.includes('fail');
                        const isInProgress = colGNormalized.includes('inprogress');

                        if ((isFailed || isInProgress) && !isRegressionTest) {
                            if (colE && !colE.includes('%') && !isNaN(colE)) colE = ((parseFloat(colE) * 100).toFixed(2) + '%').replace('.00%', '%');
                            else if (!colE) colE = '0%';
                            else colE = colE.replace('.00%', '%');

                            foundTcs.push({
                                id: `${tabName}_${i}`,
                                name: colA,
                                status: colG,
                                remaining: colE,
                                selectedFileId: '',
                                selectedTab: ''
                            });
                        }
                    }
                }
            }

            const { resolved, files } = await resolveTcMappings(foundTcs, folderLink, token);
            setIsTcMappingModalOpen(true);
            hideLoadingToast();
            showToast(`Loaded ${resolved.length} TCs and ${files.length} files from Drive.`, 'success');
        } catch (err) {
            hideLoadingToast();
            showToast("Failed to load TCs: " + err.message, 'error');
        } finally {
            setIsLoadingTcsMapping(false);
        }
    };

    const handleTcFileChange = async (tcIndex, newFileId) => {
        const targetTc = inProgressTcs[tcIndex];
        setInProgressTcs(prev => prev.map((tc, idx) => idx === tcIndex ? { ...tc, selectedFileId: newFileId, selectedTab: '' } : tc));

        if (!newFileId) {
            if (targetTc) saveTcMappingToCache(sheetName.split(',')[0], targetTc.name, '', '');
            return;
        }

        let tabs = driveFileTabsMap[newFileId];
        try {
            const token = await getGoogleTokenAsync();
            const freshTabs = await fetchTabsForSpreadsheet(newFileId, token);
            if (freshTabs.length > 0) {
                tabs = freshTabs;
                setDriveFileTabsMap(prev => ({ ...prev, [newFileId]: freshTabs }));
            } else if (!tabs) {
                tabs = [];
            }
        } catch (err) {
            if (!tabs) {
                showToast("Failed to load tabs for selected file.", 'error');
                return;
            }
        }

        const selectedFile = driveFolderFiles.find(f => f.id === newFileId);
        const matchedTab = targetTc ? findBestTabMatch(targetTc.name, tabs, selectedFile ? selectedFile.name : '') : '';
        if (targetTc) {
            saveTcMappingToCache(sheetName.split(',')[0], targetTc.name, newFileId, matchedTab);
        }

        setInProgressTcs(prev => prev.map((tc, idx) => {
            if (idx !== tcIndex) return tc;
            return { ...tc, selectedTab: matchedTab };
        }));
    };

    const handleTcTabChange = (tcIndex, newTab) => {
        const targetTc = inProgressTcs[tcIndex];
        if (targetTc) {
            saveTcMappingToCache(sheetName.split(',')[0], targetTc.name, targetTc.selectedFileId, newTab);
        }
        setInProgressTcs(prev => prev.map((tc, idx) => idx === tcIndex ? { ...tc, selectedTab: newTab } : tc));
    };

    const getGameIdFromDriveFolder = async (folderUrl, token) => {
        if (!folderUrl) return { id: null, accessible: false };
        const folderIdMatch = folderUrl.match(/(?:folders\/|d\/|id=)([a-zA-Z0-9-_]+)/);
        if (!folderIdMatch) return { id: null, accessible: true };
        const folderId = folderIdMatch[1];
        try {
            const driveApiUrl = `https://www.googleapis.com/drive/v3/files/${folderId}?fields=name&supportsAllDrives=true`;
            const res = await fetch(driveApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });

            if (!res.ok) return { id: null, accessible: false, status: res.status };

            const data = await res.json();
            const folderName = data.name || '';
            const gameIdMatch = folderName.match(/(\d{4})/);
            return { id: gameIdMatch ? gameIdMatch[1] : null, accessible: true };
        } catch (e) {
            return { id: null, accessible: false };
        }
    };

    const fetchJiraStatuses = async (projectKeysStr, isAuto = false) => {
        if (!jiraToken || !jiraCloudId) {
            if (!isAuto) initiateJiraSSO();
            return;
        }
        if (!projectKeysStr) {
            if (!isAuto) showToast("Please enter Project Key(s) before loading statuses.", 'error');
            return;
        }
        if (!isAuto) showToast('Fetching Jira metadata...', 'loading');
        try {
            const keys = projectKeysStr.split(',').map(k => k.trim()).filter(Boolean);
            const statusSet = new Set();
            const issueTypeSet = new Set();

            try {
                const prRes = await fetchWithJiraAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/api/2/priority`, { headers: { 'Accept': 'application/json' } });
                if (prRes.ok) {
                    const prData = await prRes.json();
                    if (Array.isArray(prData)) {
                        registerPriorities(prData.map(p => p.name));
                    }
                }
            } catch (e) { }

            for (const key of keys) {
                try {
                    const targetUrl = `https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/api/2/project/${key}/statuses`;
                    const res = await fetchWithJiraAuth(targetUrl, { headers: { 'Accept': 'application/json' } });
                    if (res.ok) {
                        const data = await res.json();
                        data.forEach(issueType => {
                            if (issueType.name) {
                                issueTypeSet.add(issueType.name);
                            }
                            issueType.statuses?.forEach(status => {
                                if (status && status.name) {
                                    statusSet.add(cleanStatusName(status.name));
                                }
                            });
                        });
                    }
                } catch (e) { }

                try {
                    const bRes = await fetchWithJiraAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/agile/1.0/board?projectKeyOrId=${key}`, { headers: { 'Accept': 'application/json' } });
                    if (bRes.ok) {
                        const bData = await bRes.json();
                        if (bData && bData.values && bData.values.length > 0) {
                            const fetchedBoards = bData.values.map(b => ({ id: b.id, name: b.name }));
                            setAvailableBoards(fetchedBoards);
                            setSelectedBoardId(prev => (!isAuto || !prev ? String(fetchedBoards[0].id) : prev));
                            setCustomReportName(prev => (!isAuto || !prev.trim() ? fetchedBoards[0].name : prev));
                        } else {
                            setAvailableBoards([]);
                        }
                    }
                } catch (e) {
                    console.warn("Could not load boards for project:", e);
                }
            }

            if (selectedTaskKey && selectedTaskKey.length > 0) {
                await syncSubTaskMetadata(selectedTaskKey);
            } else {
                setScannedJiraIssues([]);
                setJiraTagsList([]);
            }

            if (issueTypeSet.size > 0) {
                registerIssueTypes(Array.from(issueTypeSet));
            }

            if (statusSet.size > 0) {
                registerStatusesToFilters(Array.from(statusSet));
            }

            if (!isAuto) {
                hideLoadingToast();
                showToast("Loaded Jira metadata successfully!", 'success');
            }
        } catch (err) {
            hideLoadingToast();
            showToast("Auto-sync failed: " + err.message, 'error');
        }
    };

    const handleLoadStatuses = () => {
        fetchJiraStatuses(sheetName.trim(), false);
        syncEpicsForProject(sheetName.trim());
    };

    const filteredJiraTagsList = useMemo(() => {
        if (scannedJiraIssues.length === 0) return jiraTagsList;

        const validTags = new Set();

        scannedJiraIssues.forEach(item => {
            const matchStatus = !!checkedJiraB[item.status];
            const matchType = !!checkedIssueTypesMap[item.issueType];
            const matchPriority = !!checkedPrioritiesMap[item.priority];

            if (matchStatus && matchType && matchPriority) {
                item.tags.forEach(t => validTags.add(t));
            }
        });

        let sorted = Array.from(validTags).sort();
        if (sorted.includes('OTHERS')) {
            sorted = ['OTHERS', ...sorted.filter(t => t !== 'OTHERS')];
        }
        return sorted;
    }, [scannedJiraIssues, checkedJiraB, checkedIssueTypesMap, checkedPrioritiesMap, jiraTagsList]);

    const statusPillList = Array.from(new Set(jiraStatuses.map(cleanStatusName)));
    const activeStatusCount = statusPillList.filter(s => !!checkedJiraB[s]).length;
    const activeIssueTypesCount = jiraIssueTypesList.filter(t => !!checkedIssueTypesMap[t]).length;
    const activePrioritiesCount = jiraPrioritiesList.filter(p => !!checkedPrioritiesMap[p]).length;
    const activeTagsCount = filteredJiraTagsList.filter(t => !!checkedJiraTagsMap[t]).length;

    const unmatchedTcsCount = inProgressTcs.filter(tc => !tc.selectedFileId || !tc.selectedTab).length;
    const mappedTcsCount = inProgressTcs.length - unmatchedTcsCount;

    const filteredModalTcs = useMemo(() => {
        return inProgressTcs
            .map((tc, originalIndex) => ({ tc, originalIndex }))
            .filter(({ tc }) => {
                if (tcMappingFilter === 'unmatched' && tc.selectedFileId && tc.selectedTab) {
                    return false;
                }
                if (tcMappingSearch.trim()) {
                    const q = tcMappingSearch.trim().toLowerCase();
                    return tc.name.toLowerCase().includes(q) || tc.status.toLowerCase().includes(q);
                }
                return true;
            });
    }, [inProgressTcs, tcMappingFilter, tcMappingSearch]);

    const toggleAllIssueTypes = (selectAll) => {
        const newMap = {};
        jiraIssueTypesList.forEach(t => { newMap[t] = selectAll; });
        setCheckedIssueTypesMap(newMap);
        if (selectAll && jiraIssueTypesList.length > 0) {
            setFormErrors(prev => prev.filter(err => err !== "Worktypes (at least 1)"));
        }
    };

    const toggleAllJiraCategory = (category, selectAll) => {
        const targetList = jiraStatuses;
        const newMap = {};
        targetList.forEach(s => { newMap[s] = selectAll; });
        if (category === 'B') {
            setCheckedJiraB(newMap);
            if (selectAll && targetList.length > 0) {
                setFormErrors(prev => prev.filter(err => err !== "Jira Statuses (at least 1)"));
            }
        } else if (category === 'Unverified') setCheckedJiraUnverified(newMap);
        else if (category === 'Pending') setCheckedJiraPending(newMap);
    };

    const toggleAllJiraTags = (selectAll) => {
        setCheckedJiraTagsMap(prev => {
            const newMap = { ...prev };
            filteredJiraTagsList.forEach(t => { newMap[t] = selectAll; });
            return newMap;
        });
        if (selectAll && filteredJiraTagsList.length > 0) {
            setFormErrors(prev => prev.filter(err => err !== "Tags [Type] (at least 1)"));
        }
    };

    const toggleAllPriorities = (selectAll) => {
        const newMap = {};
        jiraPrioritiesList.forEach(p => { newMap[p] = selectAll; });
        setCheckedPrioritiesMap(newMap);
        if (selectAll && jiraPrioritiesList.length > 0) {
            setFormErrors(prev => prev.filter(err => err !== "Priorities (at least 1)"));
        }
    };

    const toggleAllScopes = (selectAll) => {
        const newMap = {};
        scopesList.forEach(s => { newMap[s] = selectAll; });
        setCheckedScopesMap(newMap);
        if (selectAll && scopesList.length > 0) {
            setFormErrors(prev => prev.filter(err => err !== "Scope of Testing (at least 1)"));
        }
    };

    const executeCopy = () => {
        if (!outputReport) {
            showToast("Execution Error: No data available to copy.", 'error');
            return;
        }
        if (navigator.clipboard && window.isSecureContext) {
            navigator.clipboard.writeText(outputReport)
                .then(() => showToast("Report copied to clipboard successfully.", 'success'))
                .catch(() => fallbackCopy(outputReport));
        } else {
            fallbackCopy(outputReport);
        }
    };

    const fallbackCopy = (text) => {
        const textArea = document.createElement("textarea");
        textArea.value = text;
        textArea.style.position = "fixed";
        textArea.style.left = "-999999px";
        textArea.style.top = "-999999px";
        document.body.appendChild(textArea);
        textArea.focus();
        textArea.select();
        try {
            document.execCommand('copy');
            showToast("Report copied to clipboard successfully.", 'success');
        } catch (err) {
            showToast("Failed to copy text.", 'error');
        }
        textArea.remove();
    };

    const handleAddNote = () => {
        setCustomNotesData(prev => [...prev, '']);
    };

    const handleNoteChange = (index, val) => {
        setCustomNotesData(prev => {
            const next = [...prev];
            next[index] = val;
            return next;
        });
    };

    const handleNoteDelete = (index) => {
        setCustomNotesData(prev => prev.filter((_, i) => i !== index));
    };

    const handleAddGameVersion = () => {
        setGameVersions(prev => [...prev, { label: '', version: '', date: '' }]);
    };

    const handleGameVersionChange = (index, field, val) => {
        const next = [...gameVersions];
        next[index] = { ...next[index], [field]: val };
        setGameVersions(next);
        const hasAny = next.some(g => g.version.trim() !== '');
        const hasHalf = next.some(g => g.label.trim() !== '' && g.version.trim() === '');
        if (hasAny && !hasHalf) {
            setFormErrors(prev => prev.filter(err => err !== "Game Version"));
        }
    };

    const handleGameVersionDelete = (index) => {
        const next = gameVersions.filter((_, i) => i !== index);
        const normalized = next.length === 0
            ? [{ label: '', version: '', date: '' }]
            : (next.length === 1 ? [{ ...next[0], label: '' }] : next);
        setGameVersions(normalized);
        const hasAny = normalized.some(g => g.version.trim() !== '');
        const hasHalf = normalized.some(g => g.label.trim() !== '' && g.version.trim() === '');
        if (hasAny && !hasHalf) {
            setFormErrors(prev => prev.filter(err => err !== "Game Version"));
        }
    };

    const scrollToError = (ref) => {
        const el = ref?.current;
        if (!el) return;

        const headerOffset = (siteHeaderRef.current?.getBoundingClientRect().height || 49) + 24;
        const rect = el.getBoundingClientRect();

        if (rect.height < window.innerHeight * 0.6) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
        } else {
            const targetTop = Math.max(0, rect.top + window.scrollY - headerOffset);
            window.scrollTo({ top: targetTop, behavior: 'smooth' });
        }

        if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) || el.getAttribute('tabindex') === '0') {
            el.focus({ preventScroll: true });
        }
    };

    const handleAddScope = () => {
        const val = newScopeInput.trim();
        if (val && !scopesList.some(s => s.toLowerCase() === val.toLowerCase())) {
            setCustomScopes(prev => [...prev, val]);
            setCheckedScopesMap(prev => ({ ...prev, [val]: true }));
            setNewScopeInput('');
            setFormErrors(prev => prev.filter(err => err !== "Scope of Testing (at least 1)"));
        }
    };

    const handleDeleteScope = (scope) => {
        setCustomScopes(prev => prev.filter(s => s !== scope));
        setCheckedScopesMap(prev => {
            const next = { ...prev };
            delete next[scope];
            return next;
        });
    };

    const handleWorkspaceSwitch = (newCloudId) => {
        setIsWorkspaceOpen(false);
        if (newCloudId === jiraCloudId) return;
        setJiraCloudId(newCloudId);
        localStorage.setItem('jira_cloud_id', newCloudId);
        localStorage.setItem('last_jira_cloud_id', newCloudId);
        setAvailableProjects([]);
        setAvailableBoards([]);
        setSelectedBoardId('');
        setEpicOptions([]);
        setEpicTasksList([]);
        setSelectedEpicKey([]);
        setSelectedTaskKey([]);
        setJiraStatuses([]);
        setJiraPrioritiesList([]);
        setJiraIssueTypesList([]);
        setJiraTagsList([]);
        setScannedJiraIssues([]);
        setAuthTrigger(prev => prev + 1);
        showToast("Switched Jira Workspace", 'success');
    };

    const handleGenerate = async () => {
        if (!jiraToken || !jiraCloudId) {
            initiateJiraSSO();
            return;
        }
        const projectKeysInput = sheetName.split(',').map(k => k.trim()).filter(Boolean);
        const qcNamesInput = qcNames.trim();
        const versionAppInput = versionApp.trim();
        const rawCocosInput = cocosVersion.trim().replace(/^cocos\s*:?\s*/i, '');
        const normalizedCocosVersion = rawCocosInput
            .split('/')
            .map(v => v.trim())
            .filter(v => v && v.toLowerCase() !== 'v')
            .map(v => (v.toLowerCase().startsWith('v') ? 'v' + v.slice(1) : 'v' + v))
            .join('/');
        const sheetTabNameInput = sheetTabName;
        const isAppRequired = chkWebapp || chkApptek;
        const selectedScopes = scopesList.filter(scope => checkedScopesMap[scope] === undefined ? false : checkedScopesMap[scope]);
        const sharedInputValue = linkShared.trim();
        const preprodInputValue = linkPreprod.trim();

        const boardIdInput = String(selectedBoardId).trim();
        const customReportNameInput = customReportName.trim();

        let errors = [];
        if (projectKeysInput.length === 0) errors.push("Project Key");
        if (!boardIdInput) errors.push("Board ID");
        if (!customReportNameInput) errors.push("Report Name");
        if (!sheetTabNameInput || sheetTabNameInput.length === 0) errors.push("Sheet Tab Name");
        if (!qcNamesInput) errors.push("QC Team");
        const hasAnyVersion = gameVersions.some(g => g.version.trim() !== '');
        const hasHalfFilledRow = gameVersions.some(g => g.label.trim() !== '' && g.version.trim() === '');
        if (chkVersionGame && (!hasAnyVersion || hasHalfFilledRow)) errors.push("Game Version");
        if (chkGameEngine && !normalizedCocosVersion) errors.push("Game Engine (Cocos)");
        if (isAppRequired && !versionAppInput) errors.push("App Version");
        if (!chkIframe && !chkWebapp && !chkApptek && !chkPreprod) errors.push("Platforms & Links (at least 1)");
        if (selectedScopes.length === 0) errors.push("Scope of Testing (at least 1)");
        if (!selectedTaskKey || selectedTaskKey.length === 0) errors.push("Target Task / [QC] Bugs List");

        if (statusPillList.length > 0 && activeStatusCount === 0) {
            errors.push("Jira Statuses (at least 1)");
        }
        if (jiraIssueTypesList.length > 0 && activeIssueTypesCount === 0) {
            errors.push("Worktypes (at least 1)");
        }
        if (jiraPrioritiesList.length > 0 && activePrioritiesCount === 0) {
            errors.push("Priorities (at least 1)");
        }
        if (filteredJiraTagsList.length > 0 && activeTagsCount === 0) {
            errors.push("Tags [Type] (at least 1)");
        }

        setFormErrors(errors);

        if (errors.length > 0) {
            showToast("Missing required fields: " + errors.join(', '), 'error');

            const errorRefMap = [
                ["Project Key", projectKeyRef],
                ["Board ID", boardIdRef],
                ["Target Task / [QC] Bugs List", taskKeyRef],
                ["Sheet Tab Name", sheetTabNameRef],
                ["Report Name", reportNameRef],
                ["Game Engine (Cocos)", cocosVersionRef],
                ["QC Team", qcTeamRef],
                ["Game Version", gameVersionRef],
                ["Platforms & Links (at least 1)", platformsRef],
                ["App Version", appVersionRef],
                ["Scope of Testing (at least 1)", scopesRef],
                ["Jira Statuses (at least 1)", jiraStatusesRef],
                ["Worktypes (at least 1)", issueTypesRef],
                ["Priorities (at least 1)", prioritiesRef],
                ["Tags [Type] (at least 1)", jiraTagsRef]
            ];

            const firstMissing = errorRefMap.find(([msg, ref]) => errors.includes(msg) && ref.current);
            if (firstMissing) {
                scrollToError(firstMissing[1]);
            }
            return;
        }

        setIsGenerating(true);

        try {
            let finalGameId = projectKeysInput[0];
            const urlInput = "https://docs.google.com/spreadsheets/d/1XF2bOLyXoVM3Py6qYBidSe1tcfOqMuuwg14wnLVf1lA/edit?gid=45247494#gid=45247494";

            setReportSections([]);
            setEditingSectionId(null);
            showToast('Authenticating with Google...', 'loading');

            let token = '';
            try {
                token = await getGoogleTokenAsync();
            } catch (authErr) {
                hideLoadingToast();
                showToast("Google Login Failed: " + authErr.message, 'error');
                return;
            }

            showToast('Connecting to Google Sheets...', 'loading');
            let finalReport = '';
            let autoTestcaseLink = '';
            let rawSheetItems = [];
            let detectedInProgressTcs = [];
            let doneHeaderPercent = '0%';
            let inProgressHeaderPercent = '0%';
            let remainingHeaderPercent = '0%';
            let sheetValidationErrors = [];

            try {
                const spreadsheetIdMatch = urlInput.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
                if (!spreadsheetIdMatch) throw new Error("Invalid spreadsheet URL.");
                const spreadsheetId = spreadsheetIdMatch[1];

                for (const tabName of sheetTabNameInput) {
                    const sheetApiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}/values/'${encodeURIComponent(tabName)}'`;
                    let sheetRes = await fetch(sheetApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });
                    if (sheetRes.status === 401) {
                        token = await getGoogleTokenAsync(true);
                        sheetRes = await fetch(sheetApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });
                    }
                    if (!sheetRes.ok) {
                        if (sheetRes.status === 403) throw new Error("Permission denied. Check sharing settings.");
                        if (sheetRes.status === 400) throw new Error(`Tab '${tabName}' not found.`);
                        throw new Error(`Google Sheets API Error: ${sheetRes.statusText}`);
                    }
                    const sheetData = await sheetRes.json();
                    const rows = sheetData.values || [];

                    if (!autoTestcaseLink) {
                        const a1ApiUrl = `https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?ranges='${encodeURIComponent(tabName)}'!A1&fields=sheets.data.rowData.values(hyperlink,formattedValue,textFormatRuns,chipRuns)`;
                        const a1Res = await fetch(a1ApiUrl, { headers: { 'Authorization': `Bearer ${token}` } });
                        if (a1Res.ok) {
                            const a1Data = await a1Res.json();
                            try {
                                const cell = a1Data.sheets[0].data[0].rowData[0].values[0];
                                let extractedLink = '';
                                if (cell.hyperlink) extractedLink = cell.hyperlink;
                                else if (cell.chipRuns && cell.chipRuns.length > 0) {
                                    for (const run of cell.chipRuns) {
                                        if (run.chip && run.chip.richLinkProperties && run.chip.richLinkProperties.uri) { extractedLink = run.chip.richLinkProperties.uri; break; }
                                    }
                                } else if (cell.textFormatRuns && cell.textFormatRuns.length > 0) {
                                    for (const run of cell.textFormatRuns) {
                                        if (run.format && run.format.link && run.format.link.uri) { extractedLink = run.format.link.uri; break; }
                                    }
                                }
                                if (!extractedLink) extractedLink = cell.formattedValue || '';
                                autoTestcaseLink = extractedLink.trim();
                            } catch (e) {
                                autoTestcaseLink = (rows.length > 0 && rows[0].length > 0) ? rows[0][0].toString().trim() : '';
                            }
                        } else {
                            autoTestcaseLink = (rows.length > 0 && rows[0].length > 0) ? rows[0][0].toString().trim() : '';
                        }
                    }

                    if (rows.length > 1) {
                        for (let i = 1; i < rows.length; i++) {
                            const row = rows[i];
                            for (let j = 0; j < row.length; j++) {
                                const cellText = row[j] ? row[j].toString().trim().toLowerCase() : '';
                                if (cellText === '% done') {
                                    let nextVal = row[j + 1] ? row[j + 1].toString().trim() : '';
                                    if (nextVal && !nextVal.includes('%') && !isNaN(nextVal)) nextVal = ((parseFloat(nextVal) * 100).toFixed(2) + '%').replace('.00%', '%');
                                    else if (nextVal) nextVal = nextVal.replace('.00%', '%');
                                    doneHeaderPercent = nextVal || '0%';
                                } else if (cellText === '% in progress') {
                                    let nextVal = row[j + 1] ? row[j + 1].toString().trim() : '';
                                    if (nextVal && !nextVal.includes('%') && !isNaN(nextVal)) nextVal = ((parseFloat(nextVal) * 100).toFixed(2) + '%').replace('.00%', '%');
                                    else if (nextVal) nextVal = nextVal.replace('.00%', '%');
                                    inProgressHeaderPercent = nextVal || '0%';
                                } else if (cellText === '% remaining') {
                                    let nextVal = row[j + 1] ? row[j + 1].toString().trim() : '';
                                    if (nextVal && !nextVal.includes('%') && !isNaN(nextVal)) nextVal = ((parseFloat(nextVal) * 100).toFixed(2) + '%').replace('.00%', '%');
                                    else if (nextVal) nextVal = nextVal.replace('.00%', '%');
                                    remainingHeaderPercent = nextVal || '0%';
                                }
                            }

                            const colA = row[0] ? row[0].toString().trim() : '';
                            const colB = row[1] ? row[1].toString().trim() : '';
                            let colE = row[4] ? row[4].toString().trim() : '';
                            const colG = row[6] ? row[6].toString().trim() : '';
                            const colH = row[7] ? row[7].toString().trim() : '';

                            if (colA && colB && colG) {
                                const isRegressionTest = isRegressionTestName(colA);
                                let statusKey = colG.toUpperCase();
                                if (statusKey === 'REMAINING') statusKey = 'REMAINS';

                                const colGLower = colG.toLowerCase();
                                const colGNormalized = colGLower.replace(/\s+/g, '');
                                const colHLower = colH.toLowerCase();

                                const isStatusFailed = colGLower.includes('fail');
                                const isStatusBlocked = colGLower.includes('block');
                                const isStatusInProgress = colGNormalized.includes('inprogress');

                                if (isStatusFailed || isStatusBlocked || isStatusInProgress) {
                                    statusKey = 'IN PROGRESS';
                                }

                                if (colE && !colE.includes('%') && !isNaN(colE)) colE = ((parseFloat(colE) * 100).toFixed(2) + '%').replace('.00%', '%');
                                else if (!colE) colE = '0%';
                                else colE = colE.replace('.00%', '%');

                                if ((isStatusFailed || isStatusInProgress) && !isRegressionTest) {
                                    detectedInProgressTcs.push({
                                        id: `${tabName}_${i}`,
                                        name: colA,
                                        status: colG,
                                        remaining: colE,
                                        selectedFileId: '',
                                        selectedTab: ''
                                    });
                                }

                                if (!isRegressionTest && statusKey === 'REMAINS' && colE !== '100%') {
                                    sheetValidationErrors.push(`- [${colA}]: Is in REMAINS but % Remaining = ${colE} (Must be 100%)`);
                                }
                                if (!isRegressionTest && statusKey === 'DONE' && colE !== '0%') {
                                    sheetValidationErrors.push(`- [${colA}]: Is in DONE but % Remaining = ${colE} (Must be 0%)`);
                                }

                                const hasRemainingPercent = colE && colE !== '0%' && parseFloat(colE) !== 0;
                                let displayRemaining = colE;

                                if (statusKey === 'IN PROGRESS') {
                                    if (isRegressionTest && isStatusFailed) {
                                        displayRemaining = 'Failed';
                                    } else if (isStatusFailed) {
                                        if (!hasRemainingPercent) continue;
                                        displayRemaining = `${colE} Failed`;
                                    } else if (isStatusInProgress && hasRemainingPercent) {
                                        displayRemaining = `${colE} In-completed`;
                                    } else if (isStatusBlocked && hasRemainingPercent) {
                                        displayRemaining = `${colE} Blocked`;
                                    }
                                }

                                if (statusKey === 'DONE' && colHLower.includes('warning')) {
                                    displayRemaining = 'Passed with warning';
                                }

                                let disp = displayRemaining;
                                if (statusKey === 'DONE' && disp !== 'Passed with warning') disp = '';
                                if (statusKey === 'REMAINS') disp = '';

                                rawSheetItems.push({
                                    name: colA,
                                    statusKey: statusKey,
                                    displayValue: disp,
                                    rowOriginalIndex: rawSheetItems.length
                                });
                            }
                        }
                    }
                }

                if (autoTestcaseLink && (autoTestcaseLink.includes("drive.google.com") || autoTestcaseLink.includes("docs.google.com"))) {
                    showToast('Verifying Testcase link...', 'loading');
                    const driveCheck = await getGameIdFromDriveFolder(autoTestcaseLink, token);
                    if (!driveCheck.accessible) {
                        hideLoadingToast();
                        alert(`FAILED TO GENERATE:\n\nThe Drive link for the test case is inaccessible (404/403 error).\nPlease grant access or check the link again:\n${autoTestcaseLink}`);
                        return;
                    }
                    if (driveCheck.id) finalGameId = driveCheck.id;
                }

                if (detectedInProgressTcs.length > 0 && rawSheetItems.length > 0) {
                    showToast('Auto-matching & reading detailed % from TC sheets...', 'loading');
                    const { resolved: activeMappings, files: resolvedFiles } = await resolveTcMappings(detectedInProgressTcs, autoTestcaseLink, token);
                    const fileList = resolvedFiles && resolvedFiles.length > 0 ? resolvedFiles : driveFolderFiles;
                    const breakdownCache = {};
                    const tcPercentageWarnings = [];
                    let hasUnmatched = false;

                    for (const item of rawSheetItems) {
                        if (item.statusKey !== 'IN PROGRESS' || isRegressionTestName(item.name)) continue;

                        const mappedTc = activeMappings.find(
                            tc => tc.name.trim().toLowerCase() === item.name.trim().toLowerCase()
                        );

                        if (mappedTc && mappedTc.selectedFileId && mappedTc.selectedTab) {
                            const matchedFile = fileList.find(f => f.id === mappedTc.selectedFileId);
                            const isMultiCol = isMultiColumnTcFile(matchedFile ? matchedFile.name : '', mappedTc.selectedTab, item.name);
                            const cacheKey = `${mappedTc.selectedFileId}___${mappedTc.selectedTab}___${isMultiCol ? 'multi' : 'single'}`;
                            if (breakdownCache[cacheKey] === undefined) {
                                breakdownCache[cacheKey] = await fetchTcBreakdownFromTab(mappedTc.selectedFileId, mappedTc.selectedTab, token, isMultiCol);
                            }
                            const result = breakdownCache[cacheKey];
                            if (result.text) {
                                item.displayValue = result.text;
                            }
                            if (result.warning) {
                                tcPercentageWarnings.push(`- [${item.name}]: ${result.warning}`);
                            }
                        } else if (mappedTc) {
                            hasUnmatched = true;
                        }
                    }

                    if (tcPercentageWarnings.length > 0) {
                        alert(`WARNING - IN PROGRESS TCs (TOTAL % LESS THAN 100%):\n\n${tcPercentageWarnings.join('\n')}`);
                    }

                    if (hasUnmatched) {
                        setTcMappingFilter('unmatched');
                        setIsTcMappingModalOpen(true);
                    }
                }

                if (rawSheetItems.length > 0) {let normalizedItems = rawSheetItems.map(item => {
                        let cleanedName = (item.name || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/[\s\u00A0]+/g, ' ').trim();
                        let lower = cleanedName.toLowerCase();
                        let compact = lower.replace(/[^a-z0-9]/g, '');
                        let hasPc = /(^|[^a-z0-9])pc([^a-z0-9]|$)/.test(lower);
                        let finalName = cleanedName;
                        let prefix = "";
                        if (compact.includes("commonbehaviour") || compact.includes("commonbehavior")) prefix = "Common Behaviour";
                        else if (compact.includes("compatibility") || compact.includes("compat")) prefix = "Compatibility";
                        else if (compact.includes("interruption")) prefix = "Interruption";
                        else if (
                            compact.includes("bettinghistoryautodelete") ||
                            compact.includes("bethistoryautodelete") ||
                            /^autodelete($|webapp|iframe|app|ios|android|pc|on)/.test(compact)
                        ) prefix = "Betting History Auto-Delete";
                        else if (lower.includes("uat")) prefix = "UAT";

                        if (prefix && prefix !== "UAT") {
                            let type = compact.includes("webapp") ? "Webapp" : (compact.includes("iframe") ? "Iframe" : "App");
                            let os = compact.includes("ios") ? "iOS" : (compact.includes("android") ? "Android" : (hasPc ? "PC" : ""));
                            let browser = compact.includes("safari") ? "Safari" : (compact.includes("chrome") ? "Chrome" : "");
                            if (prefix === "Interruption" && !compact.includes("app")) type = "Iframe";
                            if (prefix === "Compatibility" && !compact.includes("app")) type = "Iframe";
                            if (hasPc) type = "Iframe";
                            if (type === "Iframe" && os === "Android" && !browser) browser = "Chrome";
                            if (type === "Webapp" && os === "Android" && !browser) browser = "Chrome";
                            if (os) {
                                if (browser) finalName = prefix + " " + type + " on " + os + " " + browser;
                                else finalName = prefix + " " + type + " on " + os;
                            } else if (prefix === "Betting History Auto-Delete") {
                                let hasType = compact.includes("webapp") || compact.includes("iframe") || compact.includes("app");
                                finalName = hasType ? prefix + " " + type : prefix;
                            }
                        } else if (prefix === "UAT") {
                            if (compact.includes("iframe")) finalName = "UAT Iframe";
                            else if (compact.includes("app") && !compact.includes("webapp")) finalName = "UAT App";
                            else finalName = "UAT";
                        } else if (/\bauto[\s\u2010-\u2015\u2212-]*delete\b/i.test(finalName)) {
                            finalName = finalName.replace(/\bauto[\s\u2010-\u2015\u2212-]*delete\b/gi, "Auto-Delete");
                        }
                        return { ...item, name: finalName };
                    });

                    const valueGroups = {};
                    normalizedItems.forEach(item => {
                        const groupKey = `${item.statusKey}___${item.displayValue}`;
                        if (!valueGroups[groupKey]) valueGroups[groupKey] = [];
                        valueGroups[groupKey].push(item);
                    });

                    let globalMergedLines = [];
                    const prefixes = ['Common Behaviour', 'Compatibility', 'Interruption', 'Betting History Auto-Delete', 'UAT'];

                    for (const gKey in valueGroups) {
                        let subGroupItems = [...valueGroups[gKey]];
                        const currentStatusKey = subGroupItems[0].statusKey;
                        const currentDisplayValue = subGroupItems[0].displayValue;
                        const isInProgress = currentStatusKey === 'IN PROGRESS';

                        prefixes.forEach(prefix => {
                            let currentPrefixItems = subGroupItems.filter(item => item.name.toLowerCase().startsWith(prefix.toLowerCase()));
                            subGroupItems = subGroupItems.filter(item => !currentPrefixItems.includes(item));
                            if (currentPrefixItems.length <= 1) {
                                subGroupItems = subGroupItems.concat(currentPrefixItems);
                                return;
                            }
                            if (prefix === "UAT") {
                                let hasIframe = currentPrefixItems.find(i => i.name === "UAT Iframe");
                                let hasApp = currentPrefixItems.find(i => i.name === "UAT App");
                                let otherUATs = currentPrefixItems.filter(i => i.name !== "UAT Iframe" && i.name !== "UAT App");
                                if (hasIframe && hasApp) {
                                    let minIndex = Math.min(hasIframe.rowOriginalIndex, hasApp.rowOriginalIndex);
                                    subGroupItems.push({ name: "UAT Iframe/App", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: minIndex, statusKey: currentStatusKey });
                                } else {
                                    if (hasIframe) subGroupItems.push(hasIframe);
                                    if (hasApp) subGroupItems.push(hasApp);
                                }
                                otherUATs.forEach(u => subGroupItems.push(u));
                                return;
                            }
                            let parsedItems = currentPrefixItems.map(item => {
                                let remainder = item.name.slice(prefix.length).trim();
                                let words = remainder.split(/\s+/);
                                let type = words[0];
                                let combo = words.slice(1).join(' ');
                                return { item, type, combo };
                            });
                            let typesMap = {};
                            parsedItems.forEach(p => {
                                if (!typesMap[p.type]) typesMap[p.type] = [];
                                typesMap[p.type].push(p);
                            });
                            let stage1Items = [];
                            for (let type in typesMap) {
                                let pList = typesMap[type];
                                let combos = pList.map(p => p.combo);
                                let mergedName = "";
                                let itemsToMerge = [];
                                if (prefix === "Common Behaviour") {
                                    if (type === "Webapp") {
                                        if (combos.includes("on Android Chrome") && combos.includes("on iOS Chrome") && combos.includes("on iOS Safari")) {
                                            mergedName = isInProgress ? "Common Behaviour Webapp on iOS/Android" : "Common Behaviour Webapp";
                                            itemsToMerge = pList.filter(p => ["on Android Chrome", "on iOS Chrome", "on iOS Safari"].includes(p.combo)).map(p => p.item);
                                        } else if (combos.includes("on iOS Chrome") && combos.includes("on iOS Safari")) {
                                            mergedName = isInProgress ? "Common Behaviour Webapp on iOS Safari/Chrome" : "Common Behaviour Webapp on iOS";
                                            itemsToMerge = pList.filter(p => ["on iOS Chrome", "on iOS Safari"].includes(p.combo)).map(p => p.item);
                                        }
                                    } else if (type === "App") {
                                        if (combos.includes("on Android") && combos.includes("on iOS")) {
                                            mergedName = isInProgress ? "Common Behaviour App iOS/Android" : "Common Behaviour App";
                                            itemsToMerge = pList.filter(p => ["on Android", "on iOS"].includes(p.combo)).map(p => p.item);
                                        }
                                    }
                                } else if (prefix === "Compatibility") {
                                    if (type === "Iframe") {
                                        if (combos.includes("on iOS Safari") && combos.includes("on iOS Chrome") && combos.includes("on Android Chrome")) {
                                            mergedName = isInProgress ? "Compatibility Iframe on iOS/Android" : "Compatibility Iframe";
                                            itemsToMerge = pList.filter(p => ["on iOS Safari", "on iOS Chrome", "on Android Chrome"].includes(p.combo)).map(p => p.item);
                                        } else if (combos.includes("on iOS Safari") && combos.includes("on iOS Chrome")) {
                                            mergedName = isInProgress ? "Compatibility Iframe on iOS Safari/Chrome" : "Compatibility Iframe on iOS";
                                            itemsToMerge = pList.filter(p => ["on iOS Safari", "on iOS Chrome"].includes(p.combo)).map(p => p.item);
                                        }
                                    } else if (type === "App") {
                                        if (combos.includes("on iOS") && combos.includes("on Android")) {
                                            mergedName = isInProgress ? "Compatibility App iOS/Android" : "Compatibility App";
                                            itemsToMerge = pList.filter(p => ["on iOS", "on Android"].includes(p.combo)).map(p => p.item);
                                        }
                                    }
                                } else if (prefix === "Interruption") {
                                    if (type === "Iframe") {
                                        if (combos.includes("on PC") && combos.includes("on iOS Safari") && combos.includes("on iOS Chrome") && combos.includes("on Android Chrome")) {
                                            mergedName = isInProgress ? "Interruption Iframe on PC/iOS/Android" : "Interruption Iframe";
                                            itemsToMerge = pList.filter(p => ["on PC", "on iOS Safari", "on iOS Chrome", "on Android Chrome"].includes(p.combo)).map(p => p.item);
                                        } else if (combos.includes("on iOS Safari") && combos.includes("on iOS Chrome") && combos.includes("on Android Chrome")) {
                                            mergedName = "Interruption Iframe on iOS/Android";
                                            itemsToMerge = pList.filter(p => ["on iOS Safari", "on iOS Chrome", "on Android Chrome"].includes(p.combo)).map(p => p.item);
                                        } else if (combos.includes("on PC") && combos.includes("on iOS Safari") && combos.includes("on iOS Chrome")) {
                                            mergedName = isInProgress ? "Interruption Iframe on PC/iOS Safari/Chrome" : "Interruption Iframe on PC/iOS";
                                            itemsToMerge = pList.filter(p => ["on PC", "on iOS Safari", "on iOS Chrome"].includes(p.combo)).map(p => p.item);
                                        } else if (combos.includes("on iOS Safari") && combos.includes("on iOS Chrome")) {
                                            mergedName = isInProgress ? "Interruption Iframe on iOS Safari/Chrome" : "Interruption Iframe on iOS";
                                            itemsToMerge = pList.filter(p => ["on iOS Safari", "on iOS Chrome"].includes(p.combo)).map(p => p.item);
                                        }
                                    } else if (type === "App") {
                                        if (combos.includes("on iOS") && combos.includes("on Android")) {
                                            mergedName = isInProgress ? "Interruption App iOS/Android" : "Interruption App";
                                            itemsToMerge = pList.filter(p => ["on iOS", "on Android"].includes(p.combo)).map(p => p.item);
                                        }
                                    }
                                } else if (prefix === "Betting History Auto-Delete") {
                                    if (type === "Webapp" || type === "Iframe") {
                                        if (combos.includes("on iOS Safari") && combos.includes("on iOS Chrome") && combos.includes("on Android Chrome")) {
                                            mergedName = isInProgress ? `Betting History Auto-Delete ${type} on iOS/Android` : `Betting History Auto-Delete ${type}`;
                                            itemsToMerge = pList.filter(p => ["on iOS Safari", "on iOS Chrome", "on Android Chrome"].includes(p.combo)).map(p => p.item);
                                        } else if (combos.includes("on iOS Safari") && combos.includes("on iOS Chrome")) {
                                            mergedName = isInProgress ? `Betting History Auto-Delete ${type} on iOS Safari/Chrome` : `Betting History Auto-Delete ${type} on iOS`;
                                            itemsToMerge = pList.filter(p => ["on iOS Safari", "on iOS Chrome"].includes(p.combo)).map(p => p.item);
                                        }
                                    } else if (type === "App") {
                                        if (combos.includes("on iOS") && combos.includes("on Android")) {
                                            mergedName = isInProgress ? "Betting History Auto-Delete App iOS/Android" : "Betting History Auto-Delete App";
                                            itemsToMerge = pList.filter(p => ["on iOS", "on Android"].includes(p.combo)).map(p => p.item);
                                        }
                                    }
                                }
                                if (mergedName && itemsToMerge.length > 0) {
                                    let minIndex = Math.min(...itemsToMerge.map(i => i.rowOriginalIndex || 9999));
                                    stage1Items.push({ name: mergedName, isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: minIndex, statusKey: currentStatusKey });
                                    stage1Items = stage1Items.concat(pList.filter(p => !itemsToMerge.includes(p.item)).map(p => p.item));
                                } else {
                                    stage1Items = stage1Items.concat(pList.map(p => p.item));
                                }
                            }
                            if (!isInProgress) {
                                if (prefix === "Common Behaviour") {
                                    let wItem = stage1Items.find(i => i.name === "Common Behaviour Webapp");
                                    let aItem = stage1Items.find(i => i.name === "Common Behaviour App");
                                    if (wItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== wItem && i !== aItem);
                                        stage1Items.push({ name: "Common Behaviour Webapp/App", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(wItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    }
                                } else if (prefix === "Compatibility") {
                                    let iItem = stage1Items.find(i => i.name === "Compatibility Iframe");
                                    let aItem = stage1Items.find(i => i.name === "Compatibility App");
                                    if (iItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== iItem && i !== aItem);
                                        stage1Items.push({ name: "Compatibility Iframe/App", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(iItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    }
                                } else if (prefix === "Interruption") {
                                    let iItem = stage1Items.find(i => i.name === "Interruption Iframe");
                                    let aItem = stage1Items.find(i => i.name === "Interruption App");
                                    if (iItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== iItem && i !== aItem);
                                        stage1Items.push({ name: "Interruption Iframe/App", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(iItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    }
                                } else if (prefix === "Betting History Auto-Delete") {
                                    let wItem = stage1Items.find(i => i.name === "Betting History Auto-Delete Webapp");
                                    let iItem = stage1Items.find(i => i.name === "Betting History Auto-Delete Iframe");
                                    let aItem = stage1Items.find(i => i.name === "Betting History Auto-Delete App");
                                    if (wItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== wItem && i !== aItem);
                                        stage1Items.push({ name: "Betting History Auto-Delete Webapp/App", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(wItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    } else if (iItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== iItem && i !== aItem);
                                        stage1Items.push({ name: "Betting History Auto-Delete Iframe/App", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(iItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    }
                                }
                            } else {
                                if (prefix === "Common Behaviour") {
                                    let wItem = stage1Items.find(i => i.name === "Common Behaviour Webapp on iOS/Android");
                                    let aItem = stage1Items.find(i => i.name === "Common Behaviour App iOS/Android");
                                    if (wItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== wItem && i !== aItem);
                                        stage1Items.push({ name: "Common Behaviour Webapp/App on iOS/Android", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(wItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    }
                                } else if (prefix === "Compatibility") {
                                    let iItem = stage1Items.find(i => i.name === "Compatibility Iframe on iOS/Android");
                                    let aItem = stage1Items.find(i => i.name === "Compatibility App iOS/Android");
                                    if (iItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== iItem && i !== aItem);
                                        stage1Items.push({ name: "Compatibility Iframe/App on iOS/Android", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(iItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    }
                                } else if (prefix === "Interruption") {
                                    let iItem = stage1Items.find(i => i.name === "Interruption Iframe on iOS/Android");
                                    let aItem = stage1Items.find(i => i.name === "Interruption App iOS/Android");
                                    if (iItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== iItem && i !== aItem);
                                        stage1Items.push({ name: "Interruption Iframe/App on iOS/Android", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(iItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    }
                                } else if (prefix === "Betting History Auto-Delete") {
                                    let wItem = stage1Items.find(i => i.name === "Betting History Auto-Delete Webapp on iOS/Android");
                                    let iItem = stage1Items.find(i => i.name === "Betting History Auto-Delete Iframe on iOS/Android");
                                    let aItem = stage1Items.find(i => i.name === "Betting History Auto-Delete App iOS/Android");
                                    if (wItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== wItem && i !== aItem);
                                        stage1Items.push({ name: "Betting History Auto-Delete Webapp/App on iOS/Android", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(wItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    } else if (iItem && aItem) {
                                        stage1Items = stage1Items.filter(i => i !== iItem && i !== aItem);
                                        stage1Items.push({ name: "Betting History Auto-Delete Iframe/App on iOS/Android", isMergedString: true, mergedVal: currentDisplayValue, rowOriginalIndex: Math.min(iItem.rowOriginalIndex, aItem.rowOriginalIndex), statusKey: currentStatusKey });
                                    }
                                }
                            }
                            subGroupItems = subGroupItems.concat(stage1Items);
                        });

                        subGroupItems.forEach(item => {
                            let textVal = item.isMergedString ? item.mergedVal : item.displayValue;
                            let lineText = textVal ? `  + ${item.name}: ${textVal}\n` : `  + ${item.name}\n`;
                            globalMergedLines.push({ text: lineText, rowOriginalIndex: item.rowOriginalIndex || 9999, statusKey: item.statusKey });
                        });
                    }

                    ['DONE', 'IN PROGRESS', 'REMAINS'].forEach(statusKey => {
                        let groupPercent = statusKey === 'DONE' ? doneHeaderPercent : (statusKey === 'IN PROGRESS' ? inProgressHeaderPercent : remainingHeaderPercent);
                        if (groupPercent !== '0.00%' && groupPercent !== '0%' && groupPercent !== '0.0%' && parseFloat(groupPercent) !== 0) {
                            const displayLabel = statusKey === 'DONE' ? 'PASSED' : statusKey;
                            finalReport += `- ${displayLabel}: ${groupPercent}\n`;
                            let linesForSection = globalMergedLines
                                .filter(l => l.statusKey === statusKey)
                                .sort((a, b) => a.rowOriginalIndex - b.rowOriginalIndex);
                            linesForSection.forEach(l => { finalReport += l.text; });
                        }
                    });
                }

                if (sheetValidationErrors.length > 0) {
                    hideLoadingToast();
                    alert(`FAILED TO GENERATE:\n\nThe progress data in the Google Sheet is invalid:\n\n${sheetValidationErrors.join('\n')}\n\nPlease check the failed test cases listed above.`);
                    return;
                }

            } catch (error) {
                hideLoadingToast();
                showToast("Google Sheets Error: " + error.message, 'error');
                return;
            }

            showToast('Scanning Jira data...', 'loading');
            let jiraReportSegment = '';
            let detectedBoardName = '';
            let autoJiraLink = '';
            let unverifiedCount = 0;
            let pendingCount = 0;
            let unverifiedStatusesFound = new Set();
            let pendingStatusesFound = new Set();

            try {
                let targetName = projectKeysInput.join(', ');
                let realKey = projectKeysInput[0];
                let projectStyle = '';

                try {
                    const pRes = await fetchWithJiraAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/api/2/project/${realKey}`, { headers: { 'Accept': 'application/json' } });
                    if (pRes.ok) {
                        const pData = await pRes.json();
                        if (pData && pData.name && projectKeysInput.length === 1) targetName = pData.name;
                        if (pData && pData.key) realKey = pData.key;
                        if (pData && pData.style) projectStyle = pData.style;
                    }
                } catch (e) { }

                const activeTypes = jiraIssueTypesList.filter(t => checkedIssueTypesMap[t]);
                let typeClause = activeTypes.length > 0
                    ? `issuetype in (${activeTypes.map(t => `"${t}"`).join(',')})`
                    : `issuetype in (Bug, "Bug/Defect", Improvement, Question, Sub-task)`;

                const tasksJql = selectedTaskKey.map(k => `"${k}"`).join(',');
                const finalJql = `parent in (${tasksJql}) AND ${typeClause} ORDER BY created DESC`;

                if (selectedEpicKey.length > 0) {
                    const ep = epicOptions.find(e => e.value === selectedEpicKey[0]);
                    if (ep) targetName = ep.label.replace(/\s*\([^)]*\)$/, '');
                }

                const issueMap = new Map();
                let jHasMore = true;
                let currentToken = null;

                while (jHasMore) {
                    const payload = {
                        jql: finalJql,
                        maxResults: 100,
                        fields: ["summary", "status", "issuetype", "priority"]
                    };
                    if (currentToken) payload.nextPageToken = currentToken;

                    const res = await fetchWithJiraAuth(`https://api.atlassian.com/ex/jira/${jiraCloudId}/rest/api/3/search/jql`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
                        body: JSON.stringify(payload)
                    });

                    if (!res.ok) {
                        hideLoadingToast();
                        alert(`FAILED TO GENERATE:\n\nJira Query Error (Status: ${res.status}). Please verify your Target Task or Project Key.`);
                        return;
                    }

                    const d = await res.json();
                    const items = d.issues || d.values || [];
                    items.forEach(iss => { if (iss && iss.key) issueMap.set(iss.key, iss); });

                    if (d.nextPageToken && items.length > 0) currentToken = d.nextPageToken;
                    else jHasMore = false;
                }

                const jiraIssues = Array.from(issueMap.values());
                detectedBoardName = targetName;

                const currentWorkspace = workspaces.find(ws => ws.id === jiraCloudId);
                const baseUrl = currentWorkspace ? currentWorkspace.url : `https://enotion.atlassian.net`;
                const pathPrefix = (projectStyle === 'classic') ? '/jira/software/c/projects' : '/jira/software/projects';

                let finalBoardId = selectedBoardId;

                if (!finalBoardId) {
                    finalBoardId = await fetchBoardIdByProject(jiraCloudId, realKey, fetchWithJiraAuth);
                }

                autoJiraLink = finalBoardId
                    ? `${baseUrl}${pathPrefix}/${realKey}/boards/${finalBoardId}`
                    : `${baseUrl}${pathPrefix}/${realKey}/boards`;

                const typeContainers = {};
                let totalBoardTickets = 0;
                let buildStatusCount = 0;
                let issueTypeCounts = {};
                let issueTypePriorityMap = {};
                let hasOthersBug = false;

                jiraIssues.forEach(issue => {
                    let statusName = cleanStatusName(issue.fields.status?.name);
                    if (checkedJiraUnverified[statusName]) { unverifiedCount++; unverifiedStatusesFound.add(statusName); }
                    if (checkedJiraPending[statusName]) { pendingCount++; pendingStatusesFound.add(statusName); }

                    let issueTypeNameRaw = (issue.fields.issuetype && issue.fields.issuetype.name) ? issue.fields.issuetype.name.trim() : 'Unknown';
                    let issueTypeName = issueTypeNameRaw.toUpperCase();

                    if (jiraIssueTypesList.length > 0 && checkedIssueTypesMap[issueTypeNameRaw] === false) {
                        return;
                    }

                    const summary = issue.fields.summary || '';
                    const allTags = extractAllTags(summary);

                    let tag = allTags[0];
                    if (jiraTagsList.length > 0) {
                        const matchedCheckedTags = allTags.filter(t => checkedJiraTagsMap[t]);
                        if (matchedCheckedTags.length === 0) {
                            return;
                        }
                        const scopeSet = new Set(scopesList.map(s => s.trim().toUpperCase()));
                        tag = matchedCheckedTags.find(t => scopeSet.has(t)) || matchedCheckedTags[0];
                    }

                    totalBoardTickets++;

                    let isValidStatus = false;
                    if (jiraStatuses.length > 0) {
                        if (checkedJiraB[statusName]) isValidStatus = true;
                    } else {
                        const statusClean = statusName.replace(/[^A-Z0-9]/g, '');
                        if (['TODO', 'INPROGRESS', 'FIXEDDONE', 'FIXDONE', 'RESOLVED', 'CLOSED'].includes(statusClean)) isValidStatus = true;
                    }

                    if (isValidStatus) {
                        let pName = (issue.fields.priority && issue.fields.priority.name) ? issue.fields.priority.name.trim() : 'Unknown';
                        pName = pName.charAt(0).toUpperCase() + pName.slice(1).toLowerCase();

                        if (jiraPrioritiesList.length > 0 && checkedPrioritiesMap[pName] === false) {
                            return;
                        }

                        buildStatusCount++;

                        let isBugLike = issueTypeName.includes('BUG') || issueTypeName.includes('DEFECT') || issueTypeName === 'SUB-TASK';
                        let groupKey = isBugLike ? 'BUG' : issueTypeName;

                        if (tag === 'OTHERS') {
                            hasOthersBug = true;
                        }

                        const reportTag = groupKey === 'BUG' ? normalizeReportTag(tag) : tag;

                        if (!issueTypeCounts[groupKey]) issueTypeCounts[groupKey] = 0;
                        issueTypeCounts[groupKey]++;

                        if (!issueTypePriorityMap[groupKey]) issueTypePriorityMap[groupKey] = {};
                        if (!issueTypePriorityMap[groupKey][pName]) issueTypePriorityMap[groupKey][pName] = 0;
                        issueTypePriorityMap[groupKey][pName]++;

                        if (!typeContainers[groupKey]) typeContainers[groupKey] = {};
                        if (!typeContainers[groupKey][reportTag]) typeContainers[groupKey][reportTag] = {};
                        if (!typeContainers[groupKey][reportTag][pName]) typeContainers[groupKey][reportTag][pName] = [];
                        const cleanedSummary = summary.replace(/\[.*?\]/g, '').trim();
                        const formattedSummary = cleanedSummary && !cleanedSummary.endsWith('.') ? `${cleanedSummary}.` : cleanedSummary;
                        typeContainers[groupKey][reportTag][pName].push({ key: issue.key, summary: formattedSummary });
                    }
                });

                const effectivePrioritiesOrder = jiraPrioritiesList.length > 0 ? jiraPrioritiesList : Object.keys(issueTypePriorityMap['BUG'] || {});

                let buildStatusParts = [];
                const sortedTypes = Object.keys(issueTypeCounts).sort();

                sortedTypes.forEach(tKey => {
                    const displayName = tKey.charAt(0) + tKey.slice(1).toLowerCase();
                    if (tKey === 'BUG') {
                        const pMap = issueTypePriorityMap[tKey];
                        effectivePrioritiesOrder.forEach(pr => {
                            if (pMap[pr]) buildStatusParts.push(`${pr}: ${pMap[pr]}`);
                        });
                        for (const pr in pMap) {
                            if (!effectivePrioritiesOrder.includes(pr)) buildStatusParts.push(`${pr}: ${pMap[pr]}`);
                        }
                    } else {
                        buildStatusParts.push(`${displayName}: ${issueTypeCounts[tKey]}`);
                    }
                });

                let buildNoun = buildStatusCount === 1 ? 'ticket' : 'tickets';
                let totalNoun = totalBoardTickets === 1 ? 'ticket' : 'tickets';
                let calculatedTicketStr = `${buildStatusCount} ${buildNoun}` + (buildStatusParts.length > 0 ? " (" + buildStatusParts.join(', ') + ")" : "");

                let scopeText = selectedScopes.join(', ') || 'Logic UI, Interruption, Promotion, Sound, UI, Tutorial/Trial, Compatibility';
                let summarySection = `A. [SUMMARY]\n- Scope of testing: ${scopeText}.\n- Testing Status: ${testingStatus || 'In-testing'}\n- Build status: ${calculatedTicketStr} / Total: ${totalBoardTickets} ${totalNoun}\n`;
                finalReport = summarySection + finalReport;

                if (hasOthersBug && !/^\s*\+\s*Regression[\s-]*Test:\s*Failed/im.test(finalReport)) {
                    if (finalReport.includes('- IN PROGRESS:')) {
                        finalReport = finalReport.replace(/(- IN PROGRESS:[^\n]*\n)/, '$1  + Regression Test: Failed\n');
                    } else {
                        finalReport += `- IN PROGRESS:\n  + Regression Test: Failed\n`;
                    }
                }

                const romanize = (num) => {
                    const lookup = { M: 1000, CM: 900, d: 500, CD: 400, C: 100, XC: 90, L: 50, XL: 40, X: 10, IX: 9, V: 5, IV: 4, I: 1 };
                    let roman = '';
                    for (let i in lookup) { while (num >= lookup[i]) { roman += i; num -= lookup[i]; } }
                    return roman;
                };
                let jiraBody = '';
                let sectionIndex = 1;
                const typeKeys = Object.keys(typeContainers).sort();

                typeKeys.forEach(typeKey => {
                    if (typeKey === 'BUG') {
                        const tags = Object.keys(typeContainers['BUG']);
                        if (tags.length > 0) {
                            tags.sort((a, b) => {
                                let lowerScopes = scopesList.map(s => s.toLowerCase());
                                let iA = lowerScopes.indexOf(a.toLowerCase()), iB = lowerScopes.indexOf(b.toLowerCase());
                                return (iA === -1 ? 9999 : iA) - (iB === -1 ? 9999 : iB);
                            });
                            tags.forEach(tag => {
                                jiraBody += `${romanize(sectionIndex)}. [${tag}]\n`;

                                const printPriority = (priority) => {
                                    if (typeContainers['BUG'][tag][priority]) {
                                        const tickets = typeContainers['BUG'][tag][priority];
                                        jiraBody += `- ${priority}: ${tickets.length}\n`;

                                        const pLower = priority.toLowerCase();
                                        const isHighOrAbove =
                                            pLower.includes('high') ||
                                            pLower.includes('critical') ||
                                            pLower.includes('highest');

                                        if (buildStatusCount <= 5 || isHighOrAbove) {
                                            tickets.forEach(t => { jiraBody += `    + ${t.key} - ${t.summary}\n`; });
                                        }
                                    }
                                };

                                effectivePrioritiesOrder.forEach(printPriority);
                                for (const pr in typeContainers['BUG'][tag]) {
                                    if (!effectivePrioritiesOrder.includes(pr)) printPriority(pr);
                                }
                                sectionIndex++;
                            });
                        }
                    } else {
                        let hasTickets = false;
                        const priorityMapForType = {};

                        for (const tag in typeContainers[typeKey]) {
                            for (const priority in typeContainers[typeKey][tag]) {
                                const tix = typeContainers[typeKey][tag][priority];
                                if (tix.length > 0) {
                                    hasTickets = true;
                                    if (!priorityMapForType[priority]) priorityMapForType[priority] = [];
                                    priorityMapForType[priority] = priorityMapForType[priority].concat(tix);
                                }
                            }
                        }
                        if (hasTickets) {
                            jiraBody += `${romanize(sectionIndex)}. [${typeKey}]\n`;
                            const printPriority = (priority) => {
                                if (priorityMapForType[priority]) {
                                    const tickets = priorityMapForType[priority];
                                    jiraBody += `- ${priority}: ${tickets.length}\n`;

                                    const pLower = priority.toLowerCase();
                                    const isHighOrAbove =
                                        pLower.includes('high') ||
                                        pLower.includes('critical') ||
                                        pLower.includes('highest');

                                    if (buildStatusCount <= 5 || isHighOrAbove) {
                                        tickets.forEach(t => { jiraBody += `    + ${t.key} - ${t.summary}\n`; });
                                    }
                                }
                            };

                            effectivePrioritiesOrder.forEach(printPriority);
                            for (const pr in priorityMapForType) {
                                if (!effectivePrioritiesOrder.includes(pr)) printPriority(pr);
                            }
                            sectionIndex++;
                        }
                    }
                });

                if (jiraBody.trim().length > 0) jiraReportSegment = "B. [TICKETS]\n" + jiraBody;
            } catch (error) {
                hideLoadingToast();
                showToast("Jira Error: " + error.message, 'error');
                return;
            }

            const now = new Date();
            const currentDateStr = String(now.getDate()).padStart(2, '0') + '/' + String(now.getMonth() + 1).padStart(2, '0') + '/' + now.getFullYear();
            const formatDate = (dateVal, fallback) => {
                const parts = dateVal ? dateVal.split('-') : [];
                return parts.length === 3 ? `${parts[2]}/${parts[1]}/${parts[0]}` : fallback;
            };
            const inputReportDate = formatDate(dateReport, currentDateStr);
            let baseBoardName = (detectedBoardName || projectKeysInput.join(', ')).replace(/^\[.*?\]\s*/, '').replace(/\s*-\s*/g, ' - ').trim();
            let finalReportName = customReportName.trim() ? customReportName.trim() : baseBoardName;
            let customHeader = `Report for ${finalReportName} (${inputReportDate})\n`;

            if (chkVersionGame) {
                const filledGameVersions = gameVersions
                    .map(g => ({
                        label: (g.label || '').trim(),
                        version: formatGameVersionStr(g.version),
                        date: formatDate(g.date, currentDateStr)
                    }))
                    .filter(g => g.version);

                if (filledGameVersions.length === 1) {
                    const g = filledGameVersions[0];
                    customHeader += g.label
                        ? `Version game: ${g.label}: ${g.version} (${g.date})\n`
                        : `Version game: ${g.version} (${g.date})\n`;
                } else if (filledGameVersions.length > 1) {
                    customHeader += `Version game:\n`;
                    filledGameVersions.forEach(g => {
                        customHeader += g.label
                            ? `- ${g.label}: ${g.version} (${g.date})\n`
                            : `- ${g.version} (${g.date})\n`;
                    });
                }
            }
            if (chkApptek && versionAppInput) {
                const vApp = versionAppInput.split('/').map(v => v.trim().toLowerCase().startsWith('v') ? v.trim() : 'v' + v.trim()).join('/');
                customHeader += `Version App: ${vApp}\n`;
            }
            if (chkGameEngine && normalizedCocosVersion) {
                customHeader += `Game Engine: Cocos ${normalizedCocosVersion}\n`;
            }
            if (chkEnv) {
                let envParts = [];
                if (chkIframe) envParts.push("Iframe");
                if (chkWebapp) envParts.push("Webapp");
                if (chkApptek) envParts.push("App");
                if (envParts.length > 0) {
                    customHeader += `Env: ${envParts.join('/')} - Internal Staging\n`;
                }
            }

            let linksCollected = [];
            if (chkIframe) {
                const validIframes = chkCustomIframe ? customIframesData.split('\n').map(l => l.trim()).filter(l => l !== "") : [];
                if (validIframes.length > 0) {
                    let firstLineClean = validIframes[0].toLowerCase().replace(/^-\s*/, '');
                    if (firstLineClean.startsWith("iframe")) {
                        let formattedBlock = validIframes.map((line, idx) => {
                            if (idx === 0) return line.startsWith("-") ? line : "- " + line;
                            if (line.startsWith("- ") || line.startsWith("+ ")) return "  " + line;
                            return "  - " + line;
                        }).join('\n');
                        linksCollected.push(formattedBlock);
                    } else {
                        let isNested = validIframes.length > 1 || validIframes[0].includes(":");
                        if (isNested) {
                            linksCollected.push("- Iframe:\n  - " + validIframes.join("\n  - "));
                        } else {
                            linksCollected.push("- Iframe: " + validIframes[0]);
                        }
                    }
                } else {
                    linksCollected.push(`- Iframe: https://iframe-tektale.staging.enostd.gay/en/kts${finalGameId}/?token=xxx&c=USD&ru=https://internal-portal.enostd.gay/`);
                }
            }

            if (chkPreprod) {
                const preprodLines = preprodInputValue?.split('\n').map(l => l.trim()).filter(l => l !== "") || [];
                if (preprodLines.length > 0) {
                    let firstLineClean = preprodLines[0].toLowerCase().replace(/^-\s*/, '');
                    if (firstLineClean.startsWith("preprod")) {
                        let formattedBlock = preprodLines.map((line, idx) => {
                            if (idx === 0) return line.startsWith("-") ? line : "- " + line;
                            if (line.startsWith("- ") || line.startsWith("+ ")) return "  " + line;
                            return "  - " + line;
                        }).join('\n');
                        linksCollected.push(formattedBlock);
                    } else {
                        let isNested = preprodLines.length > 1 || preprodLines[0].includes(":");
                        if (isNested) {
                            linksCollected.push("- Preprod:\n  - " + preprodLines.join("\n  - "));
                        } else {
                            linksCollected.push("- Preprod: " + preprodLines[0]);
                        }
                    }
                }
            }
            if (chkWebapp) {
                let webappVal = sharedInputValue;
                linksCollected.push("- Webapp: " + (webappVal && !isNaN(webappVal) ? `https://webapp${webappVal}tek.enostd.gay/` : webappVal));
            }
            if (chkApptek) {
                let appLinkVal = sharedInputValue;
                let appNumMatch = appLinkVal.match(/\d+/);
                if (appNumMatch) {
                    linksCollected.push("- App: TektaleC" + appNumMatch[0]);
                } else {
                    linksCollected.push("- App: " + (appLinkVal || ""));
                }
            }

            if (linksCollected.length > 0) {
                customHeader += "Link:\n" + linksCollected.join('\n') + "\n";
            }
            customHeader += "Jira: " + autoJiraLink + "\n";
            customHeader += "Test case: " + (autoTestcaseLink || "No link found in cell A1") + "\n";

            let hasJiraSection = jiraReportSegment.trim().length > 0;
            let notesSegment = hasJiraSection ? "C. [NOTES]\n" : "B. [NOTES]\n";

            if (customNotesData.some(n => n.trim() !== "")) {
                customNotesData.forEach(block => {
                    if (block.trim()) {
                        let lines = block.split('\n');
                        lines.forEach(line => {
                            let t = line.trim();
                            if (t) {
                                if (t.startsWith('-') || t.startsWith('+')) {
                                    notesSegment += line.trimEnd() + "\n";
                                } else {
                                    notesSegment += `- ${t}\n`;
                                }
                            }
                        });
                    }
                });
            }
            if (unverifiedCount > 0) {
                const arr = Array.from(unverifiedStatusesFound);
                const colStr = formatColumnList(arr);
                notesSegment += `- ${unverifiedCount} ${unverifiedCount === 1 ? 'bug remains' : 'bugs remain'} unverified in the ${colStr} ${arr.length === 1 ? 'column' : 'columns'}\n`;
            }
            if (pendingCount > 0) {
                const arr = Array.from(pendingStatusesFound);
                const colStr = formatColumnList(arr);
                notesSegment += `- There ${pendingCount === 1 ? 'is' : 'are'} ${pendingCount} pending ${pendingCount === 1 ? 'ticket' : 'tickets'} in the ${colStr} ${arr.length === 1 ? 'column' : 'columns'}\n`;
            }
            notesSegment += `- QC: ${qcNamesInput || 'Victor, Anna, Khanh, Hien, ChinSu, Thea, Atomic'}`;

            const cleanHeaderBody = customHeader.trim().replace(/\.00%/g, '%');
            const cleanSummaryBody = finalReport.trim().replace(/\.00%/g, '%');
            const cleanTicketsBody = hasJiraSection
                ? jiraReportSegment.trim().replace(/\.00%/g, '%')
                : '';
            const cleanNotesBody = notesSegment.trim().replace(/\.00%/g, '%');

            const builtSections = [
                { id: 'header', title: 'Header & Links', content: cleanHeaderBody, original: cleanHeaderBody },
                { id: 'summary', title: 'A. [SUMMARY]', content: cleanSummaryBody, original: cleanSummaryBody }
            ];

            if (cleanTicketsBody) {
                builtSections.push({ id: 'tickets', title: 'B. [TICKETS]', content: cleanTicketsBody, original: cleanTicketsBody });
            }

            builtSections.push({
                id: 'notes',
                title: hasJiraSection ? 'C. [NOTES]' : 'B. [NOTES]',
                content: cleanNotesBody,
                original: cleanNotesBody
            });

            setReportSections(builtSections);
            setEditingSectionId(null);
            hideLoadingToast();
            showToast("Report compiled successfully.", 'success');

        } finally {
            setIsGenerating(false);
        }
    };

    const selectedScopesCount = scopesList.filter(s => !!checkedScopesMap[s]).length;
    const trimmedScopeInput = newScopeInput.trim();
    const scopeExists = scopesList.some(s => s.toLowerCase() === trimmedScopeInput.toLowerCase());
    const canAddScope = Boolean(trimmedScopeInput) && !scopeExists;
    const filteredScopesList = trimmedScopeInput
        ? scopesList.filter(s => s.toLowerCase().includes(trimmedScopeInput.toLowerCase()))
        : scopesList;
    const boardOptions = availableBoards.map(b => ({ value: String(b.id), label: `${b.name} (${b.id})` }));
    const activeWorkspace = workspaces.find(ws => ws.id === jiraCloudId) || workspaces[0];
    const activeWorkspaceLabel = activeWorkspace ? `${activeWorkspace.name} (${extractDomain(activeWorkspace.url)})` : 'Select Workspace';
    const stickyOffset = headerHeight + 16;

    return (
        <div className="min-h-screen w-full bg-[#EDF5FC] text-slate-800 font-sans pb-10">
            <header ref={siteHeaderRef} className="sticky top-0 z-30 w-full bg-white/90 backdrop-blur-md border-b border-sky-200/75 px-4 py-2">
                <div className="w-full flex flex-wrap justify-between items-center gap-3">
                    <div className="flex items-center gap-2.5">
                        <div className="w-8 h-8 rounded-lg bg-sky-100 text-sky-700 border border-sky-200/90 flex items-center justify-center">
                            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
                        </div>
                        <div>
                            <h1 className="text-sm font-extrabold text-sky-950 tracking-tight leading-tight">QC Report Tool</h1>
                            <p className="text-[10px] text-slate-500 font-medium">Internal Report Generator</p>
                        </div>
                    </div>

                    <div className="flex items-center gap-2">
                        {workspaces.length > 0 && jiraToken && (
                            <div ref={workspaceDropdownRef} className="relative">
                                <button
                                    type="button"
                                    title={activeWorkspaceLabel}
                                    onClick={() => setIsWorkspaceOpen(!isWorkspaceOpen)}
                                    className="h-8 px-2.5 bg-white hover:bg-sky-50 border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-semibold text-slate-700 focus:outline-none focus:ring-2 focus:ring-sky-200/60 flex items-center gap-2 transition-all max-w-[240px]"
                                >
                                    <svg className="w-3.5 h-3.5 text-sky-600 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
                                    <span className="truncate">{activeWorkspaceLabel}</span>
                                    <svg className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${isWorkspaceOpen ? 'rotate-180' : ''}`} fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 9l-7 7-7-7" /></svg>
                                </button>
                                {isWorkspaceOpen && (
                                    <div className="absolute right-0 mt-1.5 w-64 bg-white border border-sky-200/80 rounded-xl shadow-lg shadow-sky-900/10 py-1 z-50 overflow-hidden">
                                        {workspaces.map(ws => {
                                            const wsLabel = `${ws.name} (${extractDomain(ws.url)})`;
                                            const isSelected = ws.id === jiraCloudId;
                                            return (
                                                <button
                                                    key={ws.id}
                                                    type="button"
                                                    onClick={() => handleWorkspaceSwitch(ws.id)}
                                                    className={`w-full px-3 py-1.5 text-left text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${isSelected ? 'bg-sky-100/75 text-sky-800' : 'text-slate-700 hover:bg-sky-50/70'}`}
                                                >
                                                    <span className="truncate">{wsLabel}</span>
                                                    {isSelected && <span className="text-sky-600 text-[11px] shrink-0">✓</span>}
                                                </button>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        )}

                        <div className="flex items-center gap-2 bg-sky-50/80 border border-sky-200/80 px-2.5 py-1 rounded-lg">
                            <span className={`w-2 h-2 rounded-full ${jiraToken && jiraCloudId ? 'bg-emerald-500' : 'bg-slate-300'}`}></span>
                            <span className="text-xs font-semibold text-slate-700 hidden sm:inline-block">
                                {jiraToken && jiraCloudId ? "Jira Connected" : "Disconnected"}
                            </span>
                            {jiraToken && jiraCloudId ? (
                                <button onClick={handleJiraDisconnect} className="text-[11px] px-2 py-0.5 bg-white hover:bg-sky-50 text-slate-600 hover:text-sky-800 font-semibold rounded-md border border-sky-200 hover:border-sky-300 transition-all">
                                    Disconnect
                                </button>
                            ) : (
                                <button onClick={initiateJiraSSO} className="text-xs px-2.5 py-0.5 bg-sky-600 hover:bg-sky-700 text-white font-semibold rounded-md transition-all">
                                    Connect SSO
                                </button>
                            )}
                        </div>
                    </div>
                </div>
            </header>

            <div className="w-full px-4 pt-4">
                <main className="w-full grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
                    <div className="lg:col-span-7 flex flex-col gap-4">
                        <section className="bg-white/95 border border-sky-200/80 rounded-xl p-4 shadow-[0_1px_3px_rgba(14,116,184,0.06)] flex flex-col gap-3">
                            <div className="flex items-center gap-2 pb-2 border-b border-sky-100">
                                <span className="w-5 h-5 rounded-md bg-sky-100/80 text-sky-700 text-[11px] font-bold flex items-center justify-center border border-sky-200/80">1</span>
                                <h2 className="text-xs font-bold text-sky-950">Data Sources</h2>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                                <div className="flex flex-col gap-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Studio <span className="text-rose-500">*</span></label>
                                    <div className="flex gap-1.5">
                                        <div className="flex-1 min-w-0">
                                            <SearchableDropdown
                                                ref={projectKeyRef}
                                                options={availableProjects}
                                                value={sheetName}
                                                onChange={val => {
                                                    if (val !== sheetName) {
                                                        setSelectedEpicKey([]);
                                                        setEpicOptions([]);
                                                        setSelectedTaskKey([]);
                                                        setEpicTasksList([]);
                                                        setAvailableBoards([]);
                                                        setSelectedBoardId('');
                                                    }
                                                    setSheetName(val);
                                                    setFormErrors(prev => prev.filter(err => err !== "Project Key"));
                                                }}
                                                placeholder="Select Project Key (e.g. STR)..."
                                                isError={formErrors.includes("Project Key")}
                                            />
                                        </div>
                                        <button type="button" onClick={handleLoadStatuses} className="px-2.5 h-8 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg transition-all flex items-center gap-1 shrink-0">
                                            <span>↻ Sync</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="flex flex-col gap-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Board ID <span className="text-rose-500">*</span></label>
                                    <div className="flex gap-1.5 items-center">
                                        <input
                                            ref={boardIdRef}
                                            type="text"
                                            value={selectedBoardId}
                                            onChange={e => {
                                                const val = e.target.value;
                                                setSelectedBoardId(val);
                                                const matchedBoard = availableBoards.find(b => String(b.id) === val.trim());
                                                if (matchedBoard?.name) {
                                                    setCustomReportName(matchedBoard.name);
                                                    setFormErrors(prev => prev.filter(err => err !== "Board ID" && err !== "Report Name"));
                                                } else {
                                                    setFormErrors(prev => prev.filter(err => err !== "Board ID"));
                                                }
                                            }}
                                            placeholder="ID..."
                                            className={`w-20 shrink-0 h-8 px-2 bg-white border rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none transition-all ${formErrors.includes("Board ID") ? 'border-rose-400 ring-2 ring-rose-500/15' : 'border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60'}`}
                                        />
                                        <div className="flex-1 min-w-0">
                                            <SearchableDropdown
                                                options={boardOptions}
                                                value={boardOptions.some(b => b.value === String(selectedBoardId)) ? String(selectedBoardId) : ''}
                                                onChange={val => {
                                                    if (val) {
                                                        setSelectedBoardId(val);
                                                        const matchedBoard = availableBoards.find(b => String(b.id) === String(val));
                                                        if (matchedBoard?.name) {
                                                            setCustomReportName(matchedBoard.name);
                                                        }
                                                        setFormErrors(prev => prev.filter(err => err !== "Board ID" && err !== "Report Name"));
                                                    }
                                                }}
                                                placeholder={boardOptions.length > 0 ? "Select Board..." : "Select Board..."}
                                                isError={formErrors.includes("Board ID")}
                                            />
                                        </div>
                                    </div>
                                </div>

                                <div className="flex flex-col gap-1">
                                    <div className="flex justify-between items-center">
                                        <label className="text-[11px] font-semibold text-slate-700">Select Epic (Game ID - TESTING)</label>
                                        {isLoadingEpics && <span className="text-[10px] text-sky-600 animate-pulse font-semibold">Syncing...</span>}
                                    </div>
                                    <SearchableDropdown
                                        isMulti={true}
                                        options={epicOptions}
                                        value={selectedEpicKey}
                                        onChange={handleEpicSelect}
                                        placeholder={isLoadingEpics ? "Syncing Epics..." : "Select Epic..."}
                                    />
                                </div>

                                <div className="flex flex-col gap-1">
                                    <div className="flex justify-between items-center">
                                        <label className="text-[11px] font-semibold text-slate-700">Select Task ([QC] Bug List) <span className="text-rose-500">*</span></label>
                                        {isLoadingTasks && <span className="text-[10px] text-sky-600 animate-pulse font-semibold">Loading...</span>}
                                    </div>
                                    <SearchableDropdown
                                        ref={taskKeyRef}
                                        isMulti={true}
                                        options={epicTasksList}
                                        value={selectedTaskKey}
                                        onChange={val => {
                                            setSelectedTaskKey(val);
                                            syncSubTaskMetadata(val);
                                            if (val && val.length > 0) {
                                                setFormErrors(prev => prev.filter(err => err !== "Target Task / [QC] Bugs List"));
                                            }
                                        }}
                                        placeholder={isLoadingTasks ? "Loading tasks..." : "Select Task (Default [QC] Bug List)..."}
                                        isError={formErrors.includes("Target Task / [QC] Bugs List")}
                                    />
                                </div>
                            </div>

                            <div className="pt-2.5 border-t border-sky-100 flex flex-col gap-2.5">
                                <div className="flex flex-col gap-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Google Sheet Tab <span className="text-rose-500">*</span></label>
                                    <div className="flex gap-1.5">
                                        <div className="flex-1 min-w-0">
                                            <SearchableDropdown
                                                isMulti={true}
                                                ref={sheetTabNameRef}
                                                options={availableSheetTabs.map(t => ({ value: t, label: t }))}
                                                value={sheetTabName}
                                                onChange={val => {
                                                    setSheetTabName(val);
                                                    setFormErrors(prev => prev.filter(err => err !== "Sheet Tab Name"));
                                                }}
                                                placeholder="Select Sheet Tab..."
                                                isError={formErrors.includes("Sheet Tab Name")}
                                            />
                                        </div>
                                        <button type="button" onClick={handleLoadTabs} className="px-2.5 h-8 bg-white hover:bg-sky-50 text-slate-700 hover:text-sky-800 border border-sky-200 hover:border-sky-300 text-xs font-semibold rounded-lg transition-all flex items-center justify-center shrink-0">
                                            <span>↻ Load Tabs</span>
                                        </button>
                                    </div>
                                </div>

                                <div className="px-3 py-2 bg-sky-50/70 border border-sky-200/75 rounded-lg flex flex-wrap items-center justify-between gap-2">
                                    <div className="flex items-center gap-2 min-w-0">
                                        <span className={`w-2 h-2 rounded-full shrink-0 ${unmatchedTcsCount > 0 ? 'bg-rose-500' : (inProgressTcs.length > 0 ? 'bg-emerald-500' : 'bg-slate-300')}`}></span>
                                        <span className="text-xs font-bold text-slate-700 truncate">In Progress / Failed TCs: {inProgressTcs.length}</span>
                                        {inProgressTcs.length > 0 && (
                                            unmatchedTcsCount > 0 ? (
                                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200 shrink-0">
                                                    {unmatchedTcsCount} unmatched
                                                </span>
                                            ) : (
                                                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                                    All matched
                                                </span>
                                            )
                                        )}
                                    </div>
                                    <div className="flex items-center gap-1.5 shrink-0">
                                        <button
                                            type="button"
                                            onClick={handleLoadInProgressTcs}
                                            disabled={isLoadingTcsMapping}
                                            className="px-2.5 h-7 bg-white hover:bg-sky-50 text-slate-700 border border-sky-200 hover:border-sky-300 text-[11px] font-semibold rounded-md transition-all disabled:opacity-50"
                                        >
                                            {isLoadingTcsMapping ? "Loading..." : "↻ Load"}
                                        </button>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                setTcMappingFilter('all');
                                                setIsTcMappingModalOpen(true);
                                            }}
                                            className="px-2.5 h-7 bg-sky-50 hover:bg-sky-100 text-sky-700 border border-sky-200/90 text-[11px] font-semibold rounded-md transition-all"
                                        >
                                            Edit ({inProgressTcs.length})
                                        </button>
                                    </div>
                                </div>
                            </div>
                        </section>

                        <section className="bg-white/95 border border-sky-200/80 rounded-xl p-4 shadow-[0_1px_3px_rgba(14,116,184,0.06)] flex flex-col gap-3">
                            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-sky-100">
                                <div className="flex items-center gap-2">
                                    <span className="w-5 h-5 rounded-md bg-sky-100/80 text-sky-700 text-[11px] font-bold flex items-center justify-center border border-sky-200/80">2</span>
                                    <h2 className="text-xs font-bold text-sky-950">Report & Environments</h2>
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = !chkVersionGame;
                                            setChkVersionGame(next);
                                            if (!next) setFormErrors(prev => prev.filter(err => err !== "Game Version"));
                                        }}
                                        className={`px-2.5 py-0.5 rounded-md text-[11px] transition-all flex items-center gap-1 ${chkVersionGame ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-500 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}
                                    >
                                        {chkVersionGame && <span className="text-[9px] font-extrabold">✓</span>}
                                        <span>Version game</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = !chkGameEngine;
                                            setChkGameEngine(next);
                                            if (!next) setFormErrors(prev => prev.filter(err => err !== "Game Engine (Cocos)"));
                                        }}
                                        className={`px-2.5 py-0.5 rounded-md text-[11px] transition-all flex items-center gap-1 ${chkGameEngine ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-500 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}
                                    >
                                        {chkGameEngine && <span className="text-[9px] font-extrabold">✓</span>}
                                        <span>Game Engine</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setChkEnv(!chkEnv)}
                                        className={`px-2.5 py-0.5 rounded-md text-[11px] transition-all flex items-center gap-1 ${chkEnv ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-500 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}
                                    >
                                        {chkEnv && <span className="text-[9px] font-extrabold">✓</span>}
                                        <span>Env</span>
                                    </button>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                <div className="flex flex-col gap-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Game ID - Game Name <span className="text-rose-500">*</span></label>
                                    <input
                                        ref={reportNameRef}
                                        type="text"
                                        value={customReportName}
                                        onChange={e => {
                                            setCustomReportName(e.target.value);
                                            setFormErrors(prev => prev.filter(err => err !== "Report Name"));
                                        }}
                                        placeholder="Id - Game Name"
                                        className={`w-full h-8 px-2.5 bg-white border rounded-lg text-xs font-medium text-slate-800 focus:outline-none transition-all ${formErrors.includes("Report Name") ? 'border-rose-400 ring-2 ring-rose-500/15' : 'border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60'}`}
                                    />
                                </div>

                                <div className="flex flex-col gap-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Report Date</label>
                                    <div className="relative flex items-center">
                                        <input
                                            type="date"
                                            value={dateReport}
                                            onChange={e => setDateReport(e.target.value)}
                                            className={`w-full h-8 pl-2.5 ${dateReport ? 'pr-7' : 'pr-2.5'} bg-white border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 transition-all`}
                                        />
                                        {dateReport && (
                                            <button
                                                type="button"
                                                onClick={() => setDateReport('')}
                                                title="Clear date"
                                                className="absolute right-2 text-slate-400 hover:text-rose-500 text-[11px] font-bold transition-colors"
                                            >
                                                ✕
                                            </button>
                                        )}
                                    </div>
                                </div>

                                <div className="flex flex-col gap-1">
                                    <label className="text-[11px] font-semibold text-slate-700">Testing Status</label>
                                    <input
                                        type="text"
                                        value={testingStatus}
                                        onChange={e => setTestingStatus(e.target.value)}
                                        placeholder="In-testing..."
                                        className="w-full h-8 px-2.5 bg-white border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 transition-all"
                                    />
                                </div>

                                <div className="flex flex-col gap-1">
                                    <label className={`text-[11px] font-semibold ${chkGameEngine ? 'text-slate-700' : 'text-slate-400'}`}>
                                        Game Engine (Cocos) {chkGameEngine && <span className="text-rose-500">*</span>}
                                    </label>
                                    <input
                                        ref={cocosVersionRef}
                                        type="text"
                                        disabled={!chkGameEngine}
                                        value={cocosVersion}
                                        onChange={e => {
                                            setCocosVersion(e.target.value);
                                            setFormErrors(prev => prev.filter(err => err !== "Game Engine (Cocos)"));
                                        }}
                                        placeholder="3.8.2"
                                        className={`w-full h-8 px-2.5 border rounded-lg text-xs font-medium placeholder-slate-400 focus:outline-none transition-all ${!chkGameEngine ? 'bg-slate-50 text-slate-400 border-sky-100 cursor-not-allowed opacity-70' : (formErrors.includes("Game Engine (Cocos)") ? 'bg-white text-slate-800 border-rose-400 ring-2 ring-rose-500/15' : 'bg-white text-slate-800 border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60')}`}
                                    />
                                </div>

                                <div className="flex flex-col gap-1 sm:col-span-2">
                                    <label className="text-[11px] font-semibold text-slate-700">QC Team <span className="text-rose-500">*</span></label>
                                    <input
                                        ref={qcTeamRef}
                                        type="text"
                                        value={qcNames}
                                        onChange={e => {
                                            setQcNames(e.target.value);
                                            setFormErrors(prev => prev.filter(err => err !== "QC Team"));
                                        }}
                                        placeholder="Victor, Anna..."
                                        className={`w-full h-8 px-2.5 bg-white border rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none transition-all ${formErrors.includes("QC Team") ? 'border-rose-400 ring-2 ring-rose-500/15' : 'border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60'}`}
                                    />
                                </div>

                                <div
                                    ref={gameVersionRef}
                                    className={`sm:col-span-3 flex flex-col gap-1.5 rounded-lg transition-all ${!chkVersionGame ? 'opacity-70' : ''} ${chkVersionGame && formErrors.includes("Game Version") ? 'p-2 bg-rose-50/30 border border-rose-400 ring-2 ring-rose-500/15' : ''}`}
                                >
                                    <div className="flex justify-between items-center">
                                        <label className={`text-[11px] font-semibold ${chkVersionGame ? 'text-slate-700' : 'text-slate-400'}`}>
                                            Game Version {chkVersionGame && <span className="text-rose-500">*</span>}
                                        </label>
                                        {chkVersionGame && (
                                            <button
                                                type="button"
                                                onClick={handleAddGameVersion}
                                                className="text-[11px] font-semibold text-sky-600 hover:text-sky-800"
                                            >
                                                + Add Game Version
                                            </button>
                                        )}
                                    </div>

                                    <div className="flex flex-col gap-1.5">
                                        {gameVersions.map((item, idx) => {
                                            const isMulti = gameVersions.length > 1;
                                            const hasRowError = chkVersionGame && formErrors.includes("Game Version") && !item.version.trim() && (!isMulti || item.label.trim() !== '' || !gameVersions.some(g => g.version.trim() !== ''));
                                            return (
                                                <div
                                                    key={idx}
                                                    className={`grid grid-cols-1 gap-2 items-center ${isMulti ? 'sm:grid-cols-[1.2fr_1fr_1fr_auto]' : 'sm:grid-cols-2'}`}
                                                >
                                                    {isMulti && (
                                                        <input
                                                            type="text"
                                                            disabled={!chkVersionGame}
                                                            value={item.label}
                                                            onChange={e => handleGameVersionChange(idx, 'label', e.target.value)}
                                                            placeholder={`Game name / ID (e.g. Game ${idx + 1})`}
                                                            className={`w-full h-8 px-2.5 border rounded-lg text-xs font-medium placeholder-slate-400 focus:outline-none transition-all ${!chkVersionGame ? 'bg-slate-50 text-slate-400 border-sky-100 cursor-not-allowed' : 'bg-white text-slate-800 border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60'}`}
                                                        />
                                                    )}

                                                    <input
                                                        type="text"
                                                        disabled={!chkVersionGame}
                                                        value={item.version}
                                                        onChange={e => handleGameVersionChange(idx, 'version', e.target.value)}
                                                        placeholder={isMulti ? 'Version (e.g. 1.0.0)' : '1.0.0'}
                                                        className={`w-full h-8 px-2.5 border rounded-lg text-xs font-medium placeholder-slate-400 focus:outline-none transition-all ${!chkVersionGame ? 'bg-slate-50 text-slate-400 border-sky-100 cursor-not-allowed' : (hasRowError ? 'bg-white text-slate-800 border-rose-400 ring-2 ring-rose-500/15' : 'bg-white text-slate-800 border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60')}`}
                                                    />

                                                    <div className="relative flex items-center">
                                                        <input
                                                            type="date"
                                                            disabled={!chkVersionGame}
                                                            value={item.date}
                                                            onChange={e => handleGameVersionChange(idx, 'date', e.target.value)}
                                                            className={`w-full h-8 pl-2.5 ${item.date && chkVersionGame ? 'pr-7' : 'pr-2.5'} border rounded-lg text-xs font-medium focus:outline-none transition-all ${!chkVersionGame ? 'bg-slate-50 text-slate-400 border-sky-100 cursor-not-allowed' : 'bg-white text-slate-800 border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60'}`}
                                                        />
                                                        {item.date && chkVersionGame && (
                                                            <button
                                                                type="button"
                                                                onClick={() => handleGameVersionChange(idx, 'date', '')}
                                                                title="Clear date"
                                                                className="absolute right-2 text-slate-400 hover:text-rose-500 text-[11px] font-bold transition-colors"
                                                            >
                                                                ✕
                                                            </button>
                                                        )}
                                                    </div>

                                                    {isMulti && (
                                                        <button
                                                            type="button"
                                                            disabled={!chkVersionGame}
                                                            onClick={() => handleGameVersionDelete(idx)}
                                                            title="Remove"
                                                            className="p-1.5 text-rose-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all disabled:opacity-40 justify-self-end sm:justify-self-auto"
                                                        >
                                                            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                            </svg>
                                                        </button>
                                                    )}
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            </div>

                            <div
                                ref={platformsRef}
                                className={`flex flex-col gap-2 pt-2 border-t border-sky-100 rounded-lg transition-all ${formErrors.includes("Platforms & Links (at least 1)") ? 'p-2 ring-2 ring-rose-500/20 border border-rose-400 bg-rose-50/30' : ''}`}
                            >
                                <label className="text-[11px] font-semibold text-slate-700">Platforms & Links <span className="text-rose-500">*</span></label>
                                <div className="flex flex-wrap gap-1.5">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = !chkIframe;
                                            setChkIframe(next);
                                            if (!next) setChkCustomIframe(false);
                                            if (next) setFormErrors(prev => prev.filter(err => err !== "Platforms & Links (at least 1)"));
                                        }}
                                        className={`px-3 py-1 rounded-lg text-xs transition-all flex items-center gap-1.5 ${chkIframe ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}
                                    >
                                        {chkIframe && <span className="text-[10px] font-extrabold">✓</span>}
                                        <span>Iframe</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = !chkWebapp;
                                            setChkWebapp(next);
                                            if (next) setFormErrors(prev => prev.filter(err => err !== "Platforms & Links (at least 1)"));
                                        }}
                                        className={`px-3 py-1 rounded-lg text-xs transition-all flex items-center gap-1.5 ${chkWebapp ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}
                                    >
                                        {chkWebapp && <span className="text-[10px] font-extrabold">✓</span>}
                                        <span>Webapp</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = !chkApptek;
                                            setChkApptek(next);
                                            if (next) setFormErrors(prev => prev.filter(err => err !== "Platforms & Links (at least 1)"));
                                        }}
                                        className={`px-3 py-1 rounded-lg text-xs transition-all flex items-center gap-1.5 ${chkApptek ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}
                                    >
                                        {chkApptek && <span className="text-[10px] font-extrabold">✓</span>}
                                        <span>App</span>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => {
                                            const next = !chkPreprod;
                                            setChkPreprod(next);
                                            if (next) setFormErrors(prev => prev.filter(err => err !== "Platforms & Links (at least 1)"));
                                        }}
                                        className={`px-3 py-1 rounded-lg text-xs transition-all flex items-center gap-1.5 ${chkPreprod ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}
                                    >
                                        {chkPreprod && <span className="text-[10px] font-extrabold">✓</span>}
                                        <span>Preprod</span>
                                    </button>
                                    {chkIframe && (
                                        <button type="button" onClick={() => setChkCustomIframe(!chkCustomIframe)} className={`px-3 py-1 rounded-lg text-xs transition-all flex items-center gap-1.5 ${chkCustomIframe ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}>
                                            {chkCustomIframe && <span className="text-[10px] font-extrabold">✓</span>}
                                            <span>Custom Iframe</span>
                                        </button>
                                    )}
                                </div>

                                {(chkWebapp || chkApptek) && (
                                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 bg-sky-50/60 rounded-lg border border-sky-200/75">
                                        <div className="flex flex-col gap-1">
                                            <label className="text-[11px] font-semibold text-slate-700">App Version <span className="text-rose-500">*</span></label>
                                            <input
                                                ref={appVersionRef}
                                                type="text"
                                                value={versionApp}
                                                onChange={e => {
                                                    setVersionApp(e.target.value);
                                                    setFormErrors(prev => prev.filter(err => err !== "App Version"));
                                                }}
                                                placeholder="3.41.790"
                                                className={`h-8 px-2.5 bg-white border rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none transition-all ${formErrors.includes("App Version") ? 'border-rose-400 ring-2 ring-rose-500/15' : 'border-sky-200/90 hover:border-sky-300 focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60'}`}
                                            />
                                        </div>
                                        <div className="flex flex-col gap-1">
                                            <label className="text-[11px] font-semibold text-slate-700">Webapp / App Link or ID</label>
                                            <input type="text" value={linkShared} onChange={e => setLinkShared(e.target.value)} placeholder="Server number (e.g. 8) or URL..." className="w-full h-8 px-2.5 bg-white border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 transition-all" />
                                        </div>
                                    </div>
                                )}

                                {chkPreprod && (
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[11px] font-semibold text-slate-700">Preprod Link</label>
                                        <textarea
                                            value={linkPreprod}
                                            onChange={e => setLinkPreprod(e.target.value)}
                                            ref={el => { if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; } }}
                                            placeholder="Preprod - Custom:&#10;KM: https://...&#10;EN: https://..."
                                            rows="2"
                                            className="w-full p-2 bg-white border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 overflow-hidden resize-none transition-all"
                                        />
                                    </div>
                                )}

                                {chkIframe && chkCustomIframe && (
                                    <div className="flex flex-col gap-1">
                                        <label className="text-[11px] font-semibold text-slate-700">Custom Iframes</label>
                                        <textarea
                                            value={customIframesData}
                                            onChange={e => setCustomIframesData(e.target.value)}
                                            ref={el => { if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; } }}
                                            placeholder="Iframe - Custom Staging:&#10;KM: https://...&#10;EN: https://..."
                                            rows="2"
                                            className="w-full p-2 bg-white border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 overflow-hidden resize-none transition-all"
                                        />
                                    </div>
                                )}
                            </div>

                            <div className="pt-2 border-t border-sky-100 flex flex-col gap-1.5">
                                <div className="flex justify-between items-center">
                                    <label className="text-[11px] font-semibold text-slate-700">Custom Notes</label>
                                    <button type="button" onClick={handleAddNote} className="text-[11px] font-semibold text-sky-600 hover:text-sky-800 flex items-center gap-1">+ Add Note</button>
                                </div>
                                {customNotesData.length === 0 ? (
                                    <p className="text-[11px] text-slate-400 italic">No custom notes added.</p>
                                ) : (
                                    customNotesData.map((noteText, idx) => (
                                        <div key={idx} className="flex gap-1.5 items-start">
                                            <textarea
                                                value={noteText}
                                                onChange={e => handleNoteChange(idx, e.target.value)}
                                                ref={el => { if (el) { el.style.height = "auto"; el.style.height = el.scrollHeight + "px"; } }}
                                                placeholder="Custom notes..."
                                                rows="2"
                                                className="flex-1 p-2 bg-white border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 overflow-hidden resize-none transition-all"
                                            />
                                            <button type="button" onClick={() => handleNoteDelete(idx)} className="p-1.5 text-rose-500 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-all mt-0.5">
                                                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" /></svg>
                                            </button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </section>

                        <section
                            ref={scopesRef}
                            className={`bg-white/95 border rounded-xl p-4 shadow-[0_1px_3px_rgba(14,116,184,0.06)] flex flex-col gap-2.5 transition-all ${formErrors.includes("Scope of Testing (at least 1)") ? 'border-rose-400 ring-2 ring-rose-500/15' : 'border-sky-200/80'}`}
                        >
                            <div className="flex items-center justify-between pb-2 border-b border-sky-100">
                                <div className="flex items-center gap-2">
                                    <span className="w-5 h-5 rounded-md bg-sky-100/80 text-sky-700 text-[11px] font-bold flex items-center justify-center border border-sky-200/80">3</span>
                                    <h2 className="text-xs font-bold text-sky-950">Scope of Testing <span className="text-rose-500">*</span></h2>
                                    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getFilterBadgeClass(selectedScopesCount, scopesList.length)}`}>
                                        {selectedScopesCount}/{scopesList.length}
                                    </span>
                                </div>
                                <div className="flex gap-2 text-[11px]">
                                    <button type="button" onClick={() => toggleAllScopes(true)} className="text-sky-600 hover:text-sky-800 hover:underline font-semibold">All</button>
                                    <span className="text-slate-300">|</span>
                                    <button type="button" onClick={() => toggleAllScopes(false)} className="text-slate-500 hover:underline">None</button>
                                </div>
                            </div>

                            <div className="flex gap-1.5">
                                <div className="relative flex-1 min-w-0">
                                    <input
                                        type="text"
                                        value={newScopeInput}
                                        onChange={e => setNewScopeInput(e.target.value)}
                                        onKeyDown={e => e.key === 'Enter' && canAddScope && handleAddScope()}
                                        placeholder="Search or add custom scope..."
                                        className="w-full h-8 pl-2.5 pr-7 bg-white border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-medium text-slate-800 placeholder-slate-400 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 transition-all"
                                    />
                                    {newScopeInput && (
                                        <button
                                            type="button"
                                            onClick={() => setNewScopeInput('')}
                                            className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 text-[11px]"
                                        >
                                            ✕
                                        </button>
                                    )}
                                </div>
                                <button
                                    type="button"
                                    onClick={handleAddScope}
                                    disabled={!canAddScope}
                                    className={`px-2.5 h-8 text-xs font-bold rounded-lg border transition-all shrink-0 ${canAddScope ? 'bg-sky-600 hover:bg-sky-700 text-white border-sky-600' : 'bg-sky-50 text-slate-400 border-sky-200/70 cursor-not-allowed'}`}
                                >
                                    + Add
                                </button>
                            </div>

                            <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-4 gap-1.5">
                                {filteredScopesList.length > 0 ? filteredScopesList.map(scope => {
                                    const isChecked = !!checkedScopesMap[scope];
                                    return (
                                        <div
                                            key={scope}
                                            title={scope}
                                            onClick={() => {
                                                const next = !isChecked;
                                                setCheckedScopesMap(p => ({ ...p, [scope]: next }));
                                                if (next) setFormErrors(prev => prev.filter(err => err !== "Scope of Testing (at least 1)"));
                                            }}
                                            className={`group flex items-center justify-between gap-1 px-2 py-1.5 rounded-lg text-[11px] cursor-pointer transition-all min-w-0 ${isChecked ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}
                                        >
                                            <span className="flex items-center gap-1.5 min-w-0">
                                                <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold shrink-0 ${isChecked ? 'bg-sky-500 text-white' : 'bg-white border border-sky-300/90'}`}>{isChecked ? '✓' : ''}</span>
                                                <span className="truncate">{scope}</span>
                                            </span>
                                            {!DEFAULT_SCOPES.includes(scope) && (
                                                <button type="button" onClick={(e) => { e.stopPropagation(); handleDeleteScope(scope); }} className="text-slate-400 hover:text-rose-500 shrink-0">✕</button>
                                            )}
                                        </div>
                                    );
                                }) : (
                                    <div className="col-span-full py-2.5 text-center text-[11px] text-slate-400 italic bg-sky-50/50 rounded-lg border border-dashed border-sky-200">
                                        No matching scope found. Click <strong>+ Add</strong> to create &quot;{trimmedScopeInput}&quot;.
                                    </div>
                                )}
                            </div>
                        </section>

                        <section className="bg-white/95 border border-sky-200/80 rounded-xl p-4 shadow-[0_1px_3px_rgba(14,116,184,0.06)] flex flex-col gap-3.5">
                            <div className="flex items-center gap-2 pb-2 border-b border-sky-100">
                                <span className="w-5 h-5 rounded-md bg-sky-100/80 text-sky-700 text-[11px] font-bold flex items-center justify-center border border-sky-200/80">4</span>
                                <h2 className="text-xs font-bold text-sky-950">Jira Filters</h2>
                            </div>

                            <div
                                ref={jiraStatusesRef}
                                className={`flex flex-col gap-2.5 rounded-lg transition-all ${formErrors.includes("Jira Statuses (at least 1)") ? 'p-2 ring-2 ring-rose-500/20 border border-rose-400 bg-rose-50/30' : ''}`}
                            >
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-slate-800">Jira Statuses</span>
                                        {statusPillList.length > 0 && (
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getFilterBadgeClass(activeStatusCount, statusPillList.length)}`}>
                                                {activeStatusCount}/{statusPillList.length}
                                            </span>
                                        )}
                                    </div>
                                </div>

                                {statusPillList.length === 0 ? (
                                    <div className="py-3 text-center text-xs text-slate-400 italic">
                                        Select a Studio and click <strong>↻ Sync</strong>.
                                    </div>
                                ) : (
                                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                                        <div className="flex flex-col gap-1">
                                            <div className="flex justify-between items-center mb-0.5">
                                                <span className="text-[10px] font-bold text-sky-700 uppercase tracking-wide">Count</span>
                                                <div className="flex gap-1 text-[9px]">
                                                    <button type="button" onClick={() => toggleAllJiraCategory('B', true)} className="text-sky-600 hover:text-sky-800 hover:underline font-semibold">All</button>
                                                    <span className="text-slate-300">|</span>
                                                    <button type="button" onClick={() => toggleAllJiraCategory('B', false)} className="text-slate-500 hover:underline">None</button>
                                                </div>
                                            </div>
                                            {statusPillList.map(s => {
                                                const isChecked = !!checkedJiraB[s];
                                                return (
                                                    <div key={s} onClick={() => {
                                                        const next = !isChecked;
                                                        setCheckedJiraB(p => ({ ...p, [s]: next }));
                                                        if (next) setFormErrors(prev => prev.filter(err => err !== "Jira Statuses (at least 1)"));
                                                    }} className={`px-2 py-1 rounded-lg flex items-center justify-between cursor-pointer transition-all ${isChecked ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}>
                                                        <span className="text-[10px] truncate">{s}</span>
                                                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold shrink-0 ${isChecked ? 'bg-sky-500 text-white' : 'bg-white border border-sky-300/90'}`}>{isChecked ? '✓' : ''}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div className="flex flex-col gap-1">
                                            <div className="flex justify-between items-center mb-0.5">
                                                <span className="text-[10px] font-bold text-amber-700 uppercase tracking-wide">Unverified</span>
                                                <div className="flex gap-1 text-[9px]">
                                                    <button type="button" onClick={() => toggleAllJiraCategory('Unverified', true)} className="text-amber-600 hover:text-amber-700 hover:underline font-semibold">All</button>
                                                    <span className="text-slate-300">|</span>
                                                    <button type="button" onClick={() => toggleAllJiraCategory('Unverified', false)} className="text-slate-500 hover:underline">None</button>
                                                </div>
                                            </div>
                                            {statusPillList.map(s => {
                                                const isChecked = !!checkedJiraUnverified[s];
                                                return (
                                                    <div key={s} onClick={() => setCheckedJiraUnverified(p => ({ ...p, [s]: !isChecked }))} className={`px-2 py-1 rounded-lg flex items-center justify-between cursor-pointer transition-all ${isChecked ? 'bg-amber-50/90 border border-amber-200 text-amber-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}>
                                                        <span className="text-[10px] truncate">{s}</span>
                                                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold shrink-0 ${isChecked ? 'bg-amber-500 text-white' : 'bg-white border border-sky-300/90'}`}>{isChecked ? '✓' : ''}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>

                                        <div className="flex flex-col gap-1">
                                            <div className="flex justify-between items-center mb-0.5">
                                                <span className="text-[10px] font-bold text-violet-700 uppercase tracking-wide">Pending</span>
                                                <div className="flex gap-1 text-[9px]">
                                                    <button type="button" onClick={() => toggleAllJiraCategory('Pending', true)} className="text-violet-600 hover:text-violet-700 hover:underline font-semibold">All</button>
                                                    <span className="text-slate-300">|</span>
                                                    <button type="button" onClick={() => toggleAllJiraCategory('Pending', false)} className="text-slate-500 hover:underline">None</button>
                                                </div>
                                            </div>
                                            {statusPillList.map(s => {
                                                const isChecked = !!checkedJiraPending[s];
                                                return (
                                                    <div key={s} onClick={() => setCheckedJiraPending(p => ({ ...p, [s]: !isChecked }))} className={`px-2 py-1 rounded-lg flex items-center justify-between cursor-pointer transition-all ${isChecked ? 'bg-violet-50/90 border border-violet-200 text-violet-700 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}>
                                                        <span className="text-[10px] truncate">{s}</span>
                                                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold shrink-0 ${isChecked ? 'bg-violet-500 text-white' : 'bg-white border border-sky-300/90'}`}>{isChecked ? '✓' : ''}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="pt-3 border-t border-sky-100 grid grid-cols-1 sm:grid-cols-2 gap-4">
                                <div
                                    ref={issueTypesRef}
                                    className={`flex flex-col gap-2 rounded-lg transition-all ${formErrors.includes("Worktypes (at least 1)") ? 'p-2 ring-2 ring-rose-500/20 border border-rose-400 bg-rose-50/30' : ''}`}
                                >
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-slate-800">Worktypes</span>
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getFilterBadgeClass(activeIssueTypesCount, jiraIssueTypesList.length)}`}>
                                                {activeIssueTypesCount}/{jiraIssueTypesList.length}
                                            </span>
                                        </div>
                                        {jiraIssueTypesList.length > 0 && (
                                            <div className="flex gap-1.5 text-[10px]">
                                                <button type="button" onClick={() => toggleAllIssueTypes(true)} className="text-sky-600 hover:text-sky-800 hover:underline font-semibold">All</button>
                                                <span className="text-slate-300">|</span>
                                                <button type="button" onClick={() => toggleAllIssueTypes(false)} className="text-slate-500 hover:underline">None</button>
                                            </div>
                                        )}
                                    </div>
                                    {jiraIssueTypesList.length === 0 ? (
                                        <div className="py-2 text-center text-xs text-slate-400 italic">No worktypes loaded yet.</div>
                                    ) : (
                                        <div className="flex flex-wrap gap-1.5">
                                            {jiraIssueTypesList.map(type => {
                                                const isChecked = !!checkedIssueTypesMap[type];
                                                return (
                                                    <div key={type} onClick={() => {
                                                        const next = !isChecked;
                                                        setCheckedIssueTypesMap(p => ({ ...p, [type]: next }));
                                                        if (next) setFormErrors(prev => prev.filter(err => err !== "Worktypes (at least 1)"));
                                                    }} className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 cursor-pointer transition-all ${isChecked ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}>
                                                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold shrink-0 ${isChecked ? 'bg-sky-500 text-white' : 'bg-white border border-sky-300/90'}`}>{isChecked ? '✓' : ''}</span>
                                                        <span className="text-[11px]">{type}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>

                                <div
                                    ref={prioritiesRef}
                                    className={`flex flex-col gap-2 sm:border-l sm:border-sky-100 sm:pl-4 rounded-lg transition-all ${formErrors.includes("Priorities (at least 1)") ? 'p-2 ring-2 ring-rose-500/20 border border-rose-400 bg-rose-50/30' : ''}`}
                                >
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-slate-800">Priorities</span>
                                            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getFilterBadgeClass(activePrioritiesCount, jiraPrioritiesList.length)}`}>
                                                {activePrioritiesCount}/{jiraPrioritiesList.length}
                                            </span>
                                        </div>
                                        {jiraPrioritiesList.length > 0 && (
                                            <div className="flex gap-1.5 text-[10px]">
                                                <button type="button" onClick={() => toggleAllPriorities(true)} className="text-sky-600 hover:text-sky-800 hover:underline font-semibold">All</button>
                                                <span className="text-slate-300">|</span>
                                                <button type="button" onClick={() => toggleAllPriorities(false)} className="text-slate-500 hover:underline">None</button>
                                            </div>
                                        )}
                                    </div>
                                    {jiraPrioritiesList.length === 0 ? (
                                        <div className="py-2 text-center text-xs text-slate-400 italic">No priorities loaded yet.</div>
                                    ) : (
                                        <div className="flex flex-wrap gap-1.5">
                                            {jiraPrioritiesList.map(priority => {
                                                const isChecked = !!checkedPrioritiesMap[priority];
                                                return (
                                                    <div key={priority} onClick={() => {
                                                        const next = !isChecked;
                                                        setCheckedPrioritiesMap(p => ({ ...p, [priority]: next }));
                                                        if (next) setFormErrors(prev => prev.filter(err => err !== "Priorities (at least 1)"));
                                                    }} className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 cursor-pointer transition-all ${isChecked ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}>
                                                        <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold shrink-0 ${isChecked ? 'bg-sky-500 text-white' : 'bg-white border border-sky-300/90'}`}>{isChecked ? '✓' : ''}</span>
                                                        <span className="text-[11px]">{priority}</span>
                                                    </div>
                                                );
                                            })}
                                        </div>
                                    )}
                                </div>
                            </div>

                            <div
                                ref={jiraTagsRef}
                                className={`pt-3 border-t border-sky-100 flex flex-col gap-2 rounded-lg transition-all ${formErrors.includes("Tags [Type] (at least 1)") ? 'p-2 ring-2 ring-rose-500/20 border border-rose-400 bg-rose-50/30' : ''}`}
                            >
                                <div className="flex items-center justify-between">
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-slate-800">Tags [Type]</span>
                                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${getFilterBadgeClass(activeTagsCount, filteredJiraTagsList.length)}`}>
                                            {activeTagsCount}/{filteredJiraTagsList.length}
                                        </span>
                                    </div>
                                    {filteredJiraTagsList.length > 0 && (
                                        <div className="flex gap-1.5 text-[10px]">
                                            <button type="button" onClick={() => toggleAllJiraTags(true)} className="text-sky-600 hover:text-sky-800 hover:underline font-semibold">All</button>
                                            <span className="text-slate-300">|</span>
                                            <button type="button" onClick={() => toggleAllJiraTags(false)} className="text-slate-500 hover:underline">None</button>
                                        </div>
                                    )}
                                </div>

                                {jiraTagsList.length === 0 ? (
                                    <div className="py-2 text-center text-xs text-slate-400 italic">No tags loaded yet.</div>
                                ) : filteredJiraTagsList.length === 0 ? (
                                    <div className="py-2 text-center text-[11px] text-slate-400 italic">
                                        No tags match the selected Statuses, Worktypes, and Priorities.
                                    </div>
                                ) : (
                                    <div className="flex flex-wrap gap-1.5">
                                        {filteredJiraTagsList.map(tag => {
                                            const isChecked = !!checkedJiraTagsMap[tag];
                                            return (
                                                <div key={tag} onClick={() => {
                                                        const next = !isChecked;
                                                        setCheckedJiraTagsMap(p => ({ ...p, [tag]: next }));
                                                        if (next) setFormErrors(prev => prev.filter(err => err !== "Tags [Type] (at least 1)"));
                                                    }} className={`px-2.5 py-1 rounded-lg flex items-center gap-1.5 cursor-pointer transition-all ${isChecked ? 'bg-sky-100/80 border border-sky-300 text-sky-800 font-semibold' : 'bg-white border border-sky-200/75 text-slate-600 font-medium hover:bg-sky-50/70 hover:border-sky-300 hover:text-sky-900'}`}>
                                                    <span className={`w-3.5 h-3.5 rounded-full flex items-center justify-center text-[8px] font-bold shrink-0 ${isChecked ? 'bg-sky-500 text-white' : 'bg-white border border-sky-300/90'}`}>{isChecked ? '✓' : ''}</span>
                                                    <span className="text-[11px]">{tag}</span>
                                                </div>
                                            );
                                        })}
                                    </div>
                                )}
                            </div>
                        </section>
                    </div>

                    <aside className="lg:col-span-5 min-w-0">
                        <div
                            style={!isPreviewTall ? { top: stickyOffset } : undefined}
                            className={`${isPreviewTall ? 'lg:min-h-full bg-[#E5F0F9]/75' : 'lg:sticky bg-white/95'} border border-sky-200/80 rounded-xl shadow-[0_1px_3px_rgba(14,116,184,0.06)] flex flex-col`}
                        >
                            <div
                                ref={previewHeaderRef}
                                style={isPreviewTall ? { top: stickyOffset } : undefined}
                                className={`${isPreviewTall ? "relative lg:sticky z-20 -mt-px -mx-px border-t border-x border-sky-200/80 bg-[#F0F7FC] lg:before:content-[''] lg:before:block lg:before:absolute lg:before:-top-4 lg:before:-left-px lg:before:-right-px lg:before:h-7 lg:before:bg-[#EDF5FC] lg:before:-z-10" : 'bg-sky-50/60'} px-4 py-3 border-b border-sky-200/75 rounded-t-xl flex items-center justify-between gap-2 shrink-0`}
                            >
                                <div className="flex items-center gap-2 min-w-0">
                                    <span className={`w-2 h-2 rounded-full shrink-0 ${outputReport ? 'bg-emerald-500' : 'bg-slate-300'}`}></span>
                                    <h2 className="text-xs font-bold text-sky-950 truncate">Live Report Preview</h2>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                    <button
                                        type="button"
                                        onClick={handleGenerate}
                                        disabled={isGenerating}
                                        className="px-3.5 h-8 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg transition-all disabled:opacity-50 flex items-center justify-center gap-1.5 whitespace-nowrap"
                                    >
                                        {isGenerating ? (
                                            <>
                                                <svg className="animate-spin h-3.5 w-3.5 text-white" fill="none" viewBox="0 0 24 24">
                                                    <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle>
                                                    <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path>
                                                </svg>
                                                <span>Generating...</span>
                                            </>
                                        ) : (
                                            <span>Generate Report</span>
                                        )}
                                    </button>

                                    <button
                                        type="button"
                                        onClick={executeCopy}
                                        disabled={!outputReport}
                                        className="px-3 h-8 bg-sky-100 hover:bg-sky-200/80 text-sky-800 border border-sky-200/90 text-xs font-semibold rounded-lg transition-all disabled:bg-slate-100/80 disabled:text-slate-400 disabled:border-sky-100 flex items-center justify-center gap-1.5 whitespace-nowrap"
                                    >
                                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2" d="M8 5H6a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2v-1M8 5a2 2 0 002 2h2a2 2 0 002-2M8 5a2 2 0 012-2h2a2 2 0 012 2m0 0h2a2 2 0 012 2v3m2 4H10m0 0l3-3m-3 3l3 3" />
                                        </svg>
                                        <span>Copy Report</span>
                                    </button>
                                </div>
                            </div>

                            <div className="flex-1 bg-[#E5F0F9]/75 rounded-b-xl">
                                <div ref={previewBodyRef} className="p-3 space-y-2.5">
                                {reportSections.length > 0 ? (
                                    <>
                                        {hasEditedSections && (
                                            <div className="flex items-center justify-between px-3 py-1.5 bg-amber-50 border border-amber-200 rounded-lg">
                                                <span className="text-[11px] font-semibold text-amber-800">Report has manual edits</span>
                                                <button
                                                    type="button"
                                                    onClick={handleResetAllSections}
                                                    className="text-[11px] font-bold text-amber-700 hover:text-amber-900 underline"
                                                >
                                                    Reset All
                                                </button>
                                            </div>
                                        )}
                                        {reportSections.map(section => {
                                            const isEditing = editingSectionId === section.id;
                                            const isEdited = section.content !== section.original;
                                            const rowCount = Math.max(4, section.content.split('\n').length + 1);
                                            return (
                                                <div
                                                    key={section.id}
                                                    className={`bg-white border rounded-xl min-w-0 transition-all ${isEditing ? 'border-sky-400 ring-2 ring-sky-100 shadow-sm' : 'border-sky-200/80'}`}
                                                >
                                                    <div className="px-3 py-1.5 bg-sky-50/70 border-b border-sky-100 rounded-t-xl flex items-center justify-between gap-2">
                                                        <div className="flex items-center gap-2 min-w-0">
                                                            <span className="text-[11px] font-bold text-slate-700 truncate">{section.title}</span>
                                                            {isEdited && (
                                                                <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 border border-amber-200 shrink-0">
                                                                    Edited
                                                                </span>
                                                            )}
                                                        </div>
                                                        <div className="flex items-center gap-2 shrink-0">
                                                            {isEdited && (
                                                                <button
                                                                    type="button"
                                                                    onClick={() => handleResetSection(section.id)}
                                                                    className="text-[10px] font-semibold text-slate-500 hover:text-sky-700 underline"
                                                                >
                                                                    Reset
                                                                </button>
                                                            )}
                                                            <button
                                                                type="button"
                                                                onClick={() => setEditingSectionId(isEditing ? null : section.id)}
                                                                className={`px-2 py-0.5 rounded text-[10px] font-semibold border transition-all ${isEditing ? 'bg-sky-600 text-white border-sky-600' : 'bg-white text-slate-600 border-sky-200 hover:border-sky-300 hover:text-sky-800'}`}
                                                            >
                                                                {isEditing ? 'Done' : 'Edit'}
                                                            </button>
                                                        </div>
                                                    </div>
                                                    <div className="p-3 min-w-0">
                                                        {isEditing ? (
                                                            <textarea
                                                                ref={previewTextareaRef}
                                                                value={section.content}
                                                                onChange={e => handleSectionContentChange(section.id, e.target.value)}
                                                                rows={rowCount}
                                                                spellCheck={false}
                                                                autoFocus
                                                                className="w-full box-border bg-sky-50/40 p-2 rounded-lg border border-sky-200 text-slate-800 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed focus:bg-white focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 resize-none overflow-hidden"
                                                            />
                                                        ) : (
                                                            <pre className="text-slate-800 font-mono text-xs whitespace-pre-wrap [overflow-wrap:anywhere] leading-relaxed select-text">
                                                                {section.content}
                                                            </pre>
                                                        )}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </>
                                ) : (
                                    <div className="py-24 flex flex-col items-center justify-center text-center p-6 text-slate-400">
                                        <svg className="w-10 h-10 mb-3 text-sky-300" fill="none" stroke="currentColor" strokeWidth="1.5" viewBox="0 0 24 24">
                                            <path strokeLinecap="round" strokeLinejoin="round" d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" />
                                        </svg>
                                        <p className="text-xs font-bold text-slate-500">No Report Generated Yet</p>
                                        <p className="text-[11px] mt-1 max-w-xs">
                                            Fill in the configuration on the left and click <strong>Generate Report</strong> to preview your formatted QC report here.
                                        </p>
                                    </div>
                                )}
                                </div>
                            </div>
                        </div>
                    </aside>
                </main>
            </div>

            {isTcMappingModalOpen && (
                <div className="fixed inset-0 bg-sky-950/25 backdrop-blur-sm z-50 flex items-center justify-center p-4">
                    <div className="bg-white rounded-2xl border border-sky-200/80 shadow-2xl shadow-sky-900/10 w-full max-w-5xl max-h-[85vh] flex flex-col overflow-hidden">
                        <div className="px-5 py-4 border-b border-sky-200/75 flex justify-between items-center bg-sky-50/70">
                            <div className="flex items-center gap-3">
                                <div className="w-8 h-8 rounded-lg bg-sky-100 text-sky-700 border border-sky-200/90 flex items-center justify-center shrink-0">
                                    <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4" /></svg>
                                </div>
                                <div>
                                    <div className="flex items-center gap-2">
                                        <h3 className="text-sm font-bold text-sky-950">In Progress / Failed TCs Mapping ({inProgressTcs.length})</h3>
                                        {unmatchedTcsCount > 0 && (
                                            <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-rose-50 text-rose-700 border border-rose-200">
                                                {unmatchedTcsCount} unmatched
                                            </span>
                                        )}
                                    </div>
                                    <p className="text-[11px] text-slate-500">Review and map test cases to their corresponding Google Spreadsheet file and tab to fetch detailed percentage progress.</p>
                                </div>
                            </div>
                            <button type="button" onClick={() => setIsTcMappingModalOpen(false)} className="text-slate-400 hover:text-sky-700 p-1.5 rounded-lg hover:bg-sky-100 transition-all">✕</button>
                        </div>

                        <div className="px-5 py-3 border-b border-sky-100 bg-white flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 flex-wrap">
                                <div className="bg-sky-100/70 p-0.5 rounded-lg flex items-center border border-sky-200/80">
                                    <button
                                        type="button"
                                        onClick={() => setTcMappingFilter('all')}
                                        className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-all ${tcMappingFilter === 'all' ? 'bg-white text-sky-800 shadow-sm' : 'text-slate-500 hover:text-sky-800'}`}
                                    >
                                        All TCs ({inProgressTcs.length})
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => setTcMappingFilter('unmatched')}
                                        className={`px-2.5 py-1 rounded-md text-xs font-bold transition-all flex items-center gap-1.5 ${tcMappingFilter === 'unmatched' ? 'bg-white text-rose-700 shadow-sm' : 'text-slate-500 hover:text-slate-800'}`}
                                    >
                                        <span>Unmatched only</span>
                                        <span className="px-1.5 py-0.5 rounded-full text-[10px] bg-rose-50 text-rose-700">{unmatchedTcsCount}</span>
                                    </button>
                                </div>

                                <input
                                    type="text"
                                    value={tcMappingSearch}
                                    onChange={e => setTcMappingSearch(e.target.value)}
                                    placeholder="Search test cases..."
                                    className="h-8 w-56 px-2.5 bg-white border border-sky-200/90 hover:border-sky-300 rounded-lg text-xs font-medium text-slate-800 focus:outline-none focus:border-sky-400 focus:ring-2 focus:ring-sky-200/60 transition-all"
                                />
                            </div>

                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-medium text-slate-400">
                                    Showing {filteredModalTcs.length} of {inProgressTcs.length} test cases
                                </span>
                                <button
                                    type="button"
                                    onClick={handleLoadInProgressTcs}
                                    disabled={isLoadingTcsMapping}
                                    className="px-2.5 h-8 bg-white hover:bg-sky-50 text-slate-700 border border-sky-200 hover:border-sky-300 text-xs font-semibold rounded-lg transition-all disabled:opacity-50"
                                >
                                    {isLoadingTcsMapping ? "Loading..." : "↻ Reload"}
                                </button>
                            </div>
                        </div>

                        <div className="p-5 overflow-y-auto flex-1 bg-[#EDF5FC]/60">
                            {inProgressTcs.length === 0 ? (
                                <div className="py-12 text-center text-xs text-slate-400 italic bg-white rounded-xl border border-dashed border-sky-200">
                                    No In Progress or Failed test cases loaded yet. Click <strong>↻ Reload</strong> or run <strong>Generate Report</strong>.
                                </div>
                            ) : filteredModalTcs.length === 0 ? (
                                <div className="py-12 text-center text-xs text-slate-400 italic bg-white rounded-xl border border-dashed border-sky-200">
                                    No test cases match the current filter.
                                </div>
                            ) : (
                                <div className="bg-white border border-sky-200/80 rounded-xl overflow-visible">
                                    <div className="grid grid-cols-12 gap-3 px-4 py-2.5 bg-sky-50/80 border-b border-sky-200/80 text-[10px] font-bold text-sky-900/70 uppercase tracking-wide rounded-t-xl">
                                        <div className="col-span-4">Test Case Name</div>
                                        <div className="col-span-1 text-center">Remaining</div>
                                        <div className="col-span-1 text-center">Status</div>
                                        <div className="col-span-4">TC File</div>
                                        <div className="col-span-2">Sheet Tab</div>
                                    </div>
                                    <div className="divide-y divide-sky-100">
                                        {filteredModalTcs.map(({ tc, originalIndex }) => {
                                            const isFailed = tc.status.toLowerCase().includes('fail');
                                            const isUnmatched = !tc.selectedFileId || !tc.selectedTab;
                                            const fileOptions = driveFolderFiles.map(f => ({ value: f.id, label: f.name }));
                                            const tabOptions = (driveFileTabsMap[tc.selectedFileId] || []).map(t => ({ value: t, label: t }));
                                            return (
                                                <div
                                                    key={tc.id}
                                                    className={`grid grid-cols-12 gap-3 px-4 py-2.5 items-center transition-colors ${isUnmatched ? 'bg-rose-50/60' : 'hover:bg-sky-50/50'}`}
                                                >
                                                    <div className="col-span-4 text-xs font-semibold text-slate-800 break-words leading-snug">
                                                        {tc.name}
                                                    </div>
                                                    <div className="col-span-1 text-center text-xs font-bold text-slate-600">
                                                        {tc.remaining}
                                                    </div>
                                                    <div className="col-span-1 text-center">
                                                        <span className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-semibold ${isFailed ? 'bg-rose-50 text-rose-700 border border-rose-200' : 'bg-amber-50 text-amber-700 border border-amber-200'}`}>
                                                            {tc.status}
                                                        </span>
                                                    </div>
                                                    <div className="col-span-4 min-w-0">
                                                        <SearchableDropdown
                                                            options={fileOptions}
                                                            value={tc.selectedFileId}
                                                            onChange={(val) => handleTcFileChange(originalIndex, val)}
                                                            placeholder="Select File..."
                                                            isError={!tc.selectedFileId}
                                                            wrapText={true}
                                                        />
                                                    </div>
                                                    <div className="col-span-2 min-w-0">
                                                        <SearchableDropdown
                                                            options={tabOptions}
                                                            value={tc.selectedTab}
                                                            onChange={(val) => handleTcTabChange(originalIndex, val)}
                                                            placeholder={tc.selectedFileId ? "Select Tab..." : "File first..."}
                                                            isError={Boolean(tc.selectedFileId) && !tc.selectedTab}
                                                            wrapText={true}
                                                        />
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </div>

                        <div className="px-5 py-3.5 border-t border-sky-200/75 flex items-center justify-between bg-sky-50/70">
                            <span className="text-xs font-semibold text-slate-600">
                                {mappedTcsCount} of {inProgressTcs.length} test cases successfully mapped.
                            </span>
                            <button
                                type="button"
                                onClick={() => setIsTcMappingModalOpen(false)}
                                className="px-5 py-2 bg-sky-600 hover:bg-sky-700 text-white text-xs font-semibold rounded-lg transition-all"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {toasts.length > 0 && (
                <div className="fixed top-5 left-1/2 -translate-x-1/2 z-[100] flex flex-col gap-3 w-full max-w-lg pointer-events-none">
                    {toasts.map(toast => (
                        <div key={toast.id} className={`pointer-events-auto p-3.5 rounded-xl shadow-lg border text-xs font-semibold flex items-center justify-between gap-4 transition-all ${toast.type === 'error' ? 'bg-rose-50 border-rose-200 text-rose-800' : (toast.type === 'loading' ? 'bg-sky-50 border-sky-200 text-sky-800' : 'bg-emerald-50 border-emerald-200 text-emerald-800')}`}>
                            <div className="flex items-center gap-2.5">
                                {toast.type === 'loading' && <svg className="animate-spin h-4 w-4 text-sky-600 shrink-0" fill="none" viewBox="0 0 24 24"><circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4"></circle><path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"></path></svg>}
                                <span className="text-sm leading-snug">{toast.message}</span>
                            </div>
                            {toast.type !== 'loading' && (
                                <button type="button" onClick={() => setToasts(prev => prev.filter(t => t.id !== toast.id))} className="text-slate-400 hover:text-slate-700 w-7 h-7 flex items-center justify-center rounded-full hover:bg-sky-900/5 transition-all shrink-0">✕</button>
                            )}
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}