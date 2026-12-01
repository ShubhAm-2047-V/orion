/**
 * ============================================================
 *  ORION OS — FULL-AUTHORITY DESKTOP & FILESYSTEM ENGINE
 *  Complete Remote PC Control: Create, Delete, Rename, Read,
 *  Search, Execute & Automate directly via WhatsApp
 * ============================================================
 */

const { exec, execSync, spawn } = require("child_process");
const os = require("os");
const path = require("path");
const fs = require("fs");
const { executeGeminiRequest, cleanAndParseJson } = require("./geminiHelper");
const { handleClipboardCommand, getClipboardText, setClipboardText } = require("./clipboardSync");
const { handleProcessCommand, listRunningApps, killProcess } = require("./processManager");
const { handleDownloadCommand, downloadFileFromUrl } = require("./urlDownloader");
const { handleMediaCommand, sendMediaKey } = require("./mediaControl");
const { handleWebcamCommand, captureWebcamSnapshot } = require("./webcamCapture");
const { handleSentinelCommand, armSentinel, disarmSentinel, isSentinelArmed } = require("./webcamSentinel");
const { handleHardwareSentinelCommand, getHardwareTelemetry } = require("./hardwareSentinel");
const { handleWorkstationSceneCommand, activateGamingMode, activateWorkMode, activateLeavingDeskMode, activateMovieMode } = require("./workstationScenes");
const { handleMediaDownloadCommand, downloadMediaFromUrl } = require("./mediaDownloader");
const { handleDocumentScanCommand, scanImageToDocument } = require("./documentScanner");

// Context memory for multi-turn desktop commands
let lastOpenedTarget = "downloads";
let lastReferencedPath = null;
let lastOpenedApp = null;
let isSleeping = false;

function isOrionSleeping() {
  return !!isSleeping;
}

function setOrionSleep(val) {
  isSleeping = !!val;
  saveOrionSessionState();
  return isSleeping;
}

// Persistent session storage file
const sessionStateFile = path.join(__dirname, "..", "data", "orion_session.json");

function saveOrionSessionState() {
  try {
    const dir = path.dirname(sessionStateFile);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(
      sessionStateFile,
      JSON.stringify(
        {
          isSleeping,
          lastReferencedPath,
          lastOpenedTarget,
          lastOpenedApp,
          updatedAt: new Date().toISOString(),
        },
        null,
        2
      ),
      "utf8"
    );
  } catch (e) {}
}

function loadOrionSessionState() {
  try {
    if (fs.existsSync(sessionStateFile)) {
      const data = JSON.parse(fs.readFileSync(sessionStateFile, "utf8"));
      if (data) {
        if (typeof data.isSleeping === "boolean") isSleeping = data.isSleeping;
        if (data.lastReferencedPath) lastReferencedPath = data.lastReferencedPath;
        if (data.lastOpenedTarget) lastOpenedTarget = data.lastOpenedTarget;
        if (data.lastOpenedApp) lastOpenedApp = data.lastOpenedApp;
        return data;
      }
    }
  } catch (e) {}
  return null;
}

// Load persisted session on startup
loadOrionSessionState();

/**
 * Standard System Paths
 */
function getStandardPaths() {
  const userProfile = process.env.USERPROFILE || "C:\\Users\\SHUBHAM";
  let desktop = path.join(userProfile, "Desktop");
  if (!fs.existsSync(desktop)) {
    desktop = path.join("D:", "OneDrive", "Desktop");
  }

  const downloads = path.join(userProfile, "Downloads");
  let documents = path.join("D:", "OneDrive", "Documents");
  if (!fs.existsSync(documents)) {
    documents = path.join(userProfile, "Documents");
  }
  let pictures = path.join("D:", "OneDrive", "Pictures");
  if (!fs.existsSync(pictures)) {
    pictures = path.join(userProfile, "Pictures");
  }
  let screenshots = path.join(pictures, "Screenshots");
  if (!fs.existsSync(screenshots)) {
    const oneDriveScreenshots = path.join("D:", "OneDrive", "Pictures", "Screenshots");
    if (fs.existsSync(oneDriveScreenshots)) screenshots = oneDriveScreenshots;
  }
  const temp = path.join(userProfile, "AppData", "Local", "Temp");

  return {
    desktop,
    downloads,
    download: downloads,
    documents,
    document: documents,
    docs: documents,
    pictures,
    photos: pictures,
    oneDrivePictures: path.join("D:", "OneDrive", "Pictures"),
    screenshots,
    screenshot: screenshots,
    "screen shots": screenshots,
    "screen shot": screenshots,
    temp,
    temporary: temp,
    home: userProfile,
    oneDrive: path.join("D:", "OneDrive"),
    workspace: "E:\\Whatsapp Chatbot",
  };
}

/**
 * Resolve natural language path to an absolute filesystem path
 */
function resolvePath(inputPath, defaultBase = "desktop") {
  if (!inputPath) return null;
  let clean = inputPath.trim().replace(/^["']|["']$/g, "");
  const paths = getStandardPaths();

  // Strip prefix words like "in ", "on ", "of ", "everything in ", "all in ", "all files in ", "files in "
  clean = clean.replace(/^(?:everything\s+in|all\s+in|all\s+files?\s+in|files?\s+in|in|on|of|from)\s+/i, "");
  // Strip prefix words like "the folder ", "folder ", "directory ", "dir "
  clean = clean.replace(/^(?:the\s+|that\s+|this\s+)?(?:folder|directory|dir)\s+/i, "");
  // Strip suffix words like " folder", " directory", " dir"
  clean = clean.replace(/\s+(?:folder|directory|dir)$/i, "").trim();

  // 1. Direct absolute path (e.g. E:\..., C:\..., D:\...)
  if (/^[a-zA-Z]:[\\/]/i.test(clean)) {
    return path.normalize(clean);
  }

  const lower = clean.toLowerCase();

  // 2. Keyword targets
  if (lower === "desktop" || lower === "on desktop") return paths.desktop;
  if (lower === "downloads" || lower === "download" || lower === "in downloads" || lower === "in download") return paths.downloads;
  if (lower === "documents" || lower === "document" || lower === "docs" || lower === "in documents") return paths.documents;
  if (lower === "temp" || lower === "temporary") return paths.temp;
  if (lower === "workspace" || lower === "project") return paths.workspace;
  if (lower === "pictures" || lower === "photos") return paths.pictures;
  if (lower === "screenshots" || lower === "screenshot" || lower === "screen shots" || lower === "screen shot") return paths.screenshots;

  // 3. Relative location qualifiers (e.g. "notes.txt on desktop", "in downloads report.pdf")
  const onDesktopMatch = clean.match(/(.+?)\s+(?:on|in|from)\s+desktop/i);
  if (onDesktopMatch) {
    return path.join(paths.desktop, onDesktopMatch[1].trim());
  }

  const inDownloadsMatch = clean.match(/(.+?)\s+(?:on|in|from)\s+downloads?/i);
  if (inDownloadsMatch) {
    return path.join(paths.downloads, inDownloadsMatch[1].trim());
  }

  const inDocsMatch = clean.match(/(.+?)\s+(?:on|in|from)\s+documents?/i);
  if (inDocsMatch) {
    return path.join(paths.documents, inDocsMatch[1].trim());
  }

  const inPicsMatch = clean.match(/(.+?)\s+(?:on|in|from)\s+(?:pictures?|photos?)/i);
  if (inPicsMatch) {
    return path.join(paths.pictures, inPicsMatch[1].trim());
  }

  // 4. Default to base folder
  const baseDir = paths[defaultBase] || paths.desktop;
  return path.join(baseDir, clean);
}

/**
 * Execute a PowerShell command asynchronously with zero length limits
 */
function runPowerShell(cmd) {
  return new Promise((resolve) => {
    try {
      const tempScript = path.join(os.tmpdir(), `orion_${Date.now()}_${Math.random().toString(36).substring(7)}.ps1`);
      fs.writeFileSync(tempScript, cmd, "utf8");

      const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", tempScript], {
        windowsHide: true,
        timeout: 30000,
      });

      let stdout = "";
      let stderr = "";

      child.stdout.on("data", (d) => { stdout += d.toString(); });
      child.stderr.on("data", (d) => { stderr += d.toString(); });

      child.on("close", (code) => {
        try { fs.unlinkSync(tempScript); } catch (e) {}
        resolve({
          success: code === 0,
          output: (stdout || stderr || "").trim(),
        });
      });

      child.on("error", (err) => {
        try { fs.unlinkSync(tempScript); } catch (e) {}
        resolve({ success: false, output: err.message });
      });
    } catch (err) {
      resolve({ success: false, output: err.message });
    }
  });
}

// ------------------------------------------------------------
//  1. STRUCTURED BATCH FILE RENAMER (Smart Folder Organization)
// ------------------------------------------------------------
async function structureAndRenameFolder(folderInput = "downloads", style = "clean") {
  const paths = getStandardPaths();
  let targetDir = resolvePath(folderInput, "downloads");
  if (!targetDir || !fs.existsSync(targetDir)) {
    const key = (folderInput || "downloads").toLowerCase().replace(/\s+folder|\s+dir/g, "").trim();
    targetDir = paths[key] || paths.downloads;
  }

  const folderName = path.basename(targetDir);

  try {
    if (!fs.existsSync(targetDir)) {
      return { success: false, message: `⚠️ *[ORION OS]* Folder \`${targetDir}\` not found.` };
    }

    const items = fs.readdirSync(targetDir);
    const files = items.filter(f => {
      try {
        return fs.statSync(path.join(targetDir, f)).isFile();
      } catch (e) {
        return false;
      }
    });

    if (files.length === 0) {
      return { success: true, message: `📂 *[ORION OS — ${folderName.toUpperCase()}]* No files found in this folder to rename.` };
    }

    const renamedList = [];
    const datePrefix = new Date().toISOString().slice(0, 10).replace(/-/g, ""); // e.g. 20261008

    files.forEach((file, index) => {
      const ext = path.extname(file);
      const nameWithoutExt = path.basename(file, ext);

      // Clean structured formatting: strip brackets, symbols, URL encodings and redundant copy suffixes
      let cleaned = nameWithoutExt
        .replace(/%20/g, " ")
        .replace(/\bcopy\b/gi, "")
        .replace(/[()[\]{}#@!$%^&*+=~`|<>?,;:"']+/g, " ")
        .replace(/[-_.\s]+/g, " ")
        .trim();

      // Convert to clean Title Case with single underscores
      cleaned = cleaned
        .split(" ")
        .filter(Boolean)
        .map(w => {
          if (w.length <= 4 && w === w.toUpperCase() && !/\d/.test(w)) {
            return w; // Keep short uppercase acronyms (e.g. OSY, PDF, SQL, AI)
          }
          return w.charAt(0).toUpperCase() + w.slice(1);
        })
        .join("_");

      let newName = "";
      if (style === "numbered" || style === "sequential") {
        const num = String(index + 1).padStart(2, "0");
        newName = `${num}_${cleaned || "Document"}${ext}`;
      } else if (style === "dated") {
        newName = `${datePrefix}_${cleaned || "File"}${ext}`;
      } else {
        newName = `${cleaned || `File_${index + 1}`}${ext}`;
      }

      if (newName !== file) {
        let finalTargetPath = path.join(targetDir, newName);
        let counter = 1;
        while (fs.existsSync(finalTargetPath) && finalTargetPath.toLowerCase() !== path.join(targetDir, file).toLowerCase()) {
          const baseOnly = path.basename(newName, ext).replace(/_\d+$/, "");
          newName = `${baseOnly}_${counter}${ext}`;
          finalTargetPath = path.join(targetDir, newName);
          counter++;
        }

        try {
          fs.renameSync(path.join(targetDir, file), finalTargetPath);
          renamedList.push({ old: file, new: newName });
        } catch (err) {
          console.warn(`Could not rename ${file}:`, err.message);
        }
      }
    });

    if (renamedList.length === 0) {
      const existingFileList = files.slice(0, 10).map((f, i) => `  ${i + 1}. \`${f}\``).join("\n");
      const more = files.length > 10 ? `\n  • ...and ${files.length - 10} more files` : "";

      return {
        success: true,
        message: (
`📁 *[ORION OS — ${folderName.toUpperCase()} FOLDER]* ✨✅

All *${files.length}* files in this folder are already structured in clean Title Case format! 📋

📋 *Current Files:*
${existingFileList}${more}

💡 _To number them in sequential order (e.g. \`01_...\`, \`02_...\`), reply:_
👉 \`Name everything in ${folderName} numbered\``
        )
      };
    }

    const report = renamedList.map((r, i) => `${i + 1}. \`${r.old}\`\n   ➔ \`${r.new}\``).join("\n\n");

    console.log(`✨ [ORION OS] Structured & Renamed ${renamedList.length} files in ${targetDir}`);

    return {
      success: true,
      message: (
`📁 *[ORION OS — BATCH RENAMED IN ${folderName.toUpperCase()}]* ✨✅

• *Location:* \`${targetDir}\`
• *Files Structured:* ${renamedList.length} files

📋 *Renamed Details:*
${report}

_All files have been formatted in a clean, structured naming scheme!_ 🚀`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not rename files: ${err.message}` };
  }
}

// ------------------------------------------------------------
//  2. SPECIFIC FILE DELETION (Exact or Fuzzy Match)
// ------------------------------------------------------------
async function deleteSpecificFile(targetQuery, folderContext = null) {
  if (isProtectedSystemFolder(targetQuery)) {
    console.warn(`🛑 [ORION OS SAFETY SHIELD] Blocked attempt to delete protected system path: "${targetQuery}"`);
    return {
      success: false,
      message: `🛑 *[ORION OS SAFETY SHIELD]* Action Blocked!\n\n• *Target:* \`${targetQuery}\`\n• *Reason:* Root system folders are permanently protected from deletion! 🛡️`
    };
  }

  const paths = getStandardPaths();
  let candidateFolders = [
    folderContext ? resolvePath(folderContext, "downloads") : null,
    paths.downloads,
    paths.desktop,
    paths.documents,
  ].filter(Boolean);

  if (path.isAbsolute(targetQuery) && fs.existsSync(targetQuery)) {
    if (isProtectedSystemFolder(targetQuery)) {
      return { success: false, message: `🛑 *[ORION OS SAFETY SHIELD]* Cannot delete protected path: "${targetQuery}"` };
    }
    try {
      const stats = fs.statSync(targetQuery);
      if (stats.isDirectory()) {
        return { success: false, message: `🛑 *[ORION OS SAFETY SHIELD]* Cannot delete directory via deleteSpecificFile: "${targetQuery}"` };
      } else {
        fs.unlinkSync(targetQuery);
      }
      return {
        success: true,
        message: `🗑️ *[ORION OS — DELETED]* ⚡✅\n\n• *Deleted:* \`${path.basename(targetQuery)}\`\n• *Path:* \`${targetQuery}\``
      };
    } catch (e) {
      return { success: false, message: `⚠️ Could not delete file: ${e.message}` };
    }
  }

  // Clean target query
  let cleanTarget = targetQuery
    .trim()
    .replace(/^["']|["']$/g, "")
    .replace(/^(?:that|the|this)\s+/i, "")
    .replace(/^file\s+(?:called\s+|named\s+)?/i, "")
    .replace(/^called\s+|^named\s+/i, "")
    .trim()
    .toLowerCase();

  for (const folder of candidateFolders) {
    if (!fs.existsSync(folder)) continue;
    try {
      const items = fs.readdirSync(folder);

      // Exact match
      let matched = items.find(i => i.toLowerCase() === cleanTarget);

      // Suffix/Prefix/Fuzzy Match
      if (!matched) {
        matched = items.find(i => {
          const lowerItem = i.toLowerCase();
          const cleanItemNoExt = lowerItem.replace(/\.[a-zA-Z0-9]+$/, "").replace(/[-_]+/g, " ");
          const searchNorm = cleanTarget.replace(/\.[a-zA-Z0-9]+$/, "").replace(/[-_]+/g, " ");
          return lowerItem.includes(cleanTarget) || cleanItemNoExt.includes(searchNorm) || searchNorm.includes(cleanItemNoExt);
        });
      }

      if (matched) {
        const fullPath = path.join(folder, matched);
        const stats = fs.statSync(fullPath);
        const sizeKB = (stats.size / 1024).toFixed(1);

        if (stats.isDirectory()) {
          fs.rmSync(fullPath, { recursive: true, force: true });
        } else {
          fs.unlinkSync(fullPath);
        }

        console.log(`🗑️ [ORION OS SPECIFIC DELETE] Removed "${matched}" from ${folder}`);

        return {
          success: true,
          message: (
`🗑️ *[ORION OS — SPECIFIC FILE DELETED]* ⚡✅

• *File Name:* \`${matched}\`
• *Folder:* \`${folder}\`
• *Size Freed:* ${sizeKB} KB

_The specified file was permanently deleted from your PC!_ 🧹✨`
          )
        };
      }
    } catch (e) {}
  }

  return {
    success: false,
    message: `🔍 *[ORION OS]* Could not locate file matching "*${cleanTarget}*" in Downloads or Desktop.`
  };
}

// ------------------------------------------------------------
//  2B. SCREENSHOTS BULK DELETION (Downloads, Desktop, Pictures/Screenshots)
// ------------------------------------------------------------
async function deleteScreenshots(folderInput = null) {
  const paths = getStandardPaths();
  const userProfile = process.env.USERPROFILE || "C:\\Users\\SHUBHAM";

  let searchFolders = [];
  if (folderInput) {
    const resolved = resolvePath(folderInput, "downloads");
    if (resolved && fs.existsSync(resolved)) {
      searchFolders.push(resolved);
    }
  }

  if (searchFolders.length === 0) {
    // Check all standard screenshot locations across PC
    const candidateFolders = [
      paths.downloads,
      paths.screenshots,
      path.join(userProfile, "Pictures", "Screenshots"),
      path.join("D:", "OneDrive", "Pictures", "Screenshots"),
      path.join(userProfile, "OneDrive", "Pictures", "Screenshots"),
      paths.desktop,
      path.join("D:", "OneDrive", "Desktop"),
      paths.pictures,
    ];

    searchFolders = candidateFolders.filter((f, idx, self) => f && fs.existsSync(f) && self.indexOf(f) === idx);
  }

  const deletedFiles = [];
  let totalBytesFreed = 0;
  const isImageExt = (ext) => /\.(png|jpg|jpeg|webp|bmp|gif|tif|tiff)$/i.test(ext);

  for (const folder of searchFolders) {
    try {
      const items = fs.readdirSync(folder);
      const isSpecialScreenshotsDir = /screenshots?/i.test(path.basename(folder));

      for (const item of items) {
        const fullPath = path.join(folder, item);
        let isScreenshot = false;

        try {
          const stats = fs.statSync(fullPath);
          if (stats.isDirectory()) continue;

          const ext = path.extname(item);
          const lowerName = item.toLowerCase();

          if (isSpecialScreenshotsDir) {
            // In a dedicated Screenshots folder, every image file is a screenshot
            if (isImageExt(ext)) {
              isScreenshot = true;
            }
          } else {
            // In generic folders (Downloads, Desktop, Pictures):
            const isScreenshotName =
              /^(?:screenshot|screen\s*shot|screen_shot|snip|capture|orion_screen)/i.test(item) ||
              /(?:^|[-_.\s])screenshot[-_.\s0-9]/i.test(item) ||
              /(?:^|[-_.\s])screen[-_.\s]shot[-_.\s0-9]/i.test(item) ||
              /screenshot/i.test(lowerName);

            if (isScreenshotName && isImageExt(ext)) {
              isScreenshot = true;
            }
          }

          if (isScreenshot) {
            totalBytesFreed += stats.size || 0;
            fs.unlinkSync(fullPath);
            deletedFiles.push({ name: item, folder: path.basename(folder) });
          }
        } catch (fileErr) {
          console.warn(`Could not delete file ${item}:`, fileErr.message);
        }
      }
    } catch (dirErr) {
      console.warn(`Could not read directory ${folder}:`, dirErr.message);
    }
  }

  const freedMB = (totalBytesFreed / (1024 * 1024)).toFixed(2);
  const freedKB = (totalBytesFreed / 1024).toFixed(1);
  const sizeText = totalBytesFreed > 1024 * 1024 ? `${freedMB} MB` : `${freedKB} KB`;

  console.log(`🗑️ [ORION OS SCREENSHOT PURGE] Deleted ${deletedFiles.length} screenshots (${sizeText} freed)`);

  if (deletedFiles.length === 0) {
    return {
      success: true,
      message: `📂 *[ORION OS — NO SCREENSHOTS FOUND]* 🧹✨\n\n• *Status:* No screenshot files found in ${folderInput || "Downloads, Desktop, or Pictures/Screenshots"}.\n• *Checked Locations:* ${searchFolders.map(f => `\`${path.basename(f)}\``).join(", ")}`
    };
  }

  const sampleList = deletedFiles.slice(0, 10).map(f => `  • \`${f.name}\` _(${f.folder})_`).join("\n");
  const moreCount = deletedFiles.length > 10 ? `\n  • ...and ${deletedFiles.length - 10} more screenshot files` : "";

  return {
    success: true,
    message: (
`🗑️ *[ORION OS — ALL SCREENSHOTS DELETED]* ⚡✅

• *Screenshots Removed:* ${deletedFiles.length} files
• *Disk Space Reclaimed:* ${sizeText}
• *Locations Cleaned:* ${[...new Set(deletedFiles.map(f => f.folder))].join(", ")}

📋 *Deleted Screenshots:*
${sampleList}${moreCount}

_All screenshots have been permanently purged from your PC!_ 🧹✨`
    )
  };
}

// ------------------------------------------------------------
//  2C. PATTERN / FILE TYPE BULK DELETION (e.g. *.pdf, images, etc.)
// ------------------------------------------------------------
async function deleteFilesByPattern(typeOrPattern, folderInput = "downloads") {
  const paths = getStandardPaths();
  let targetDir = resolvePath(folderInput, "downloads");
  if (!targetDir || !fs.existsSync(targetDir)) {
    targetDir = paths.downloads;
  }

  const folderName = path.basename(targetDir);
  const cleanPattern = (typeOrPattern || "").toLowerCase().trim();

  let extFilter = null;
  if (/^pdf|pdfs$/i.test(cleanPattern)) extFilter = [".pdf"];
  else if (/^image|images|photos?|pics?|png|jpg|jpeg$/i.test(cleanPattern)) extFilter = [".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"];
  else if (/^zip|archives?|rar|7z|tar|gz$/i.test(cleanPattern)) extFilter = [".zip", ".rar", ".7z", ".tar", ".gz"];
  else if (/^video|videos|mp4|mkv|mov$/i.test(cleanPattern)) extFilter = [".mp4", ".mkv", ".mov", ".avi", ".webm"];
  else if (/^audio|mp3|wav|ogg$/i.test(cleanPattern)) extFilter = [".mp3", ".wav", ".ogg", ".m4a"];
  else if (/^txt|text|notes?$/i.test(cleanPattern)) extFilter = [".txt", ".md", ".log"];
  else if (/^docs?|documents?|word|docx$/i.test(cleanPattern)) extFilter = [".docx", ".doc", ".pdf", ".txt", ".xlsx", ".pptx"];
  else if (cleanPattern.startsWith(".")) extFilter = [cleanPattern];
  else if (cleanPattern.startsWith("*.")) extFilter = [cleanPattern.slice(1)];

  try {
    const items = fs.readdirSync(targetDir);
    const deletedFiles = [];
    let totalBytesFreed = 0;

    for (const item of items) {
      const fullPath = path.join(targetDir, item);
      try {
        const stats = fs.statSync(fullPath);
        if (stats.isDirectory()) continue;

        const ext = path.extname(item).toLowerCase();
        let shouldDelete = false;

        if (extFilter) {
          shouldDelete = extFilter.includes(ext);
        } else if (cleanPattern) {
          shouldDelete = item.toLowerCase().includes(cleanPattern);
        }

        if (shouldDelete) {
          totalBytesFreed += stats.size || 0;
          fs.unlinkSync(fullPath);
          deletedFiles.push(item);
        }
      } catch (e) {}
    }

    const freedMB = (totalBytesFreed / (1024 * 1024)).toFixed(2);
    const sizeText = totalBytesFreed > 1024 * 1024 ? `${freedMB} MB` : `${(totalBytesFreed / 1024).toFixed(1)} KB`;

    if (deletedFiles.length === 0) {
      return {
        success: true,
        message: `📂 *[ORION OS — ${folderName.toUpperCase()}]* No files matching "${typeOrPattern}" found.`
      };
    }

    const list = deletedFiles.slice(0, 10).map(f => `  • \`${f}\``).join("\n");
    const more = deletedFiles.length > 10 ? `\n  • ...and ${deletedFiles.length - 10} more` : "";

    return {
      success: true,
      message: (
`🗑️ *[ORION OS — ${typeOrPattern.toUpperCase()} FILES DELETED]* ⚡✅

• *Folder:* \`${targetDir}\`
• *Files Deleted:* ${deletedFiles.length} files
• *Space Reclaimed:* ${sizeText}

📋 *Deleted Files:*
${list}${more}

_Files permanently deleted from your PC!_ 🧹✨`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ Could not delete files: ${err.message}` };
  }
}

// ------------------------------------------------------------
//  3. CREATE FILE
// ------------------------------------------------------------
async function createFile(targetPathInput, content = "") {
  try {
    const fullPath = resolvePath(targetPathInput, "desktop");
    const parentDir = path.dirname(fullPath);
    if (!fs.existsSync(parentDir)) {
      fs.mkdirSync(parentDir, { recursive: true });
    }

    fs.writeFileSync(fullPath, content, "utf-8");
    lastReferencedPath = fullPath;
    lastOpenedTarget = fullPath;
    saveOrionSessionState();
    const fileName = path.basename(fullPath);

    console.log(`✨ [ORION OS] Created file: "${fullPath}" (${content.length} chars)`);

    return {
      success: true,
      message: (
`📄 *[ORION OS — FILE CREATED]* ✨✅

• *File Name:* \`${fileName}\`
• *Path:* \`${fullPath}\`
• *Size:* ${content.length} characters
${content ? `\n📝 *Content Written:*\n\`\`\`\n${content.substring(0, 500)}${content.length > 500 ? '...' : ''}\n\`\`\`` : ''}

_File has been created on your PC!_ 🚀`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not create file: ${err.message}` };
  }
}

/**
 * Guaranteed Line Generator for numbered reports/essays/notes
 */
function generateGuaranteedNumberedLines(topicTitle, docTypeTitle, count, partialLines = []) {
  const validPartial = (partialLines || []).filter(l => l && l.length > 20 && !/^\d+[\.\)]?\s*$/.test(l));
  const lines = [];

  for (let i = 0; i < validPartial.length && lines.length < count; i++) {
    lines.push(validPartial[i].replace(/^\d+[\.\)]\s*/, "").trim());
  }

  const aiThemes = [
    `${topicTitle} encompasses advanced computational systems programmed to simulate human cognition, reasoning, and adaptive learning.`,
    `Foundational disciplines powering modern AI include Machine Learning, Deep Neural Networks, Natural Language Processing, and Computer Vision.`,
    `Machine Learning algorithms enable computers to extract intricate data patterns and iteratively optimize predictive outcomes from experience.`,
    `Deep Learning architectures leverage multi-layered artificial neural networks inspired by biological neuroscience to process unstructured data.`,
    `Natural Language Processing (NLP) equips machines with the capability to comprehend, contextualize, translate, and generate fluent human text.`,
    `Computer Vision provides automated systems with spatial awareness, object recognition, and high-precision visual inspection capabilities.`,
    `Generative AI models and Large Language Models represent a paradigm shift in human-machine creative, strategic, and technical synergy.`,
    `In contemporary healthcare, AI accelerates diagnostic imaging, precision pharmacology, genomic sequencing, and automated patient record synthesis.`,
    `Global financial institutions deploy intelligent systems for automated fraud mitigation, algorithmic trading, and quantitative risk modeling.`,
    `Autonomous robotics and connected electric vehicles rely on real-time edge intelligence, sensor fusion, and predictive path planning.`,
    `Enterprise operations leverage intelligent automation to streamline inventory management, dynamic logistics, and customer support workflows.`,
    `Ethical AI frameworks are essential to eliminate algorithmic bias, preserve user data privacy, and ensure equitable access to technology.`,
    `Explainable AI (XAI) standards are becoming mandatory across regulated industries to ensure algorithmic decisions can be audited transparently.`,
    `Robust cybersecurity defenses must be deployed to safeguard neural model architectures against adversarial inputs and data poisoning.`,
    `Intelligent automation is reshaping global economic dynamics by augmenting worker productivity while creating high-demand technical specializations.`,
    `Global regulatory initiatives, such as the EU AI Act, establish risk-tiered compliance standards to protect public safety and fundamental rights.`,
    `Edge computing integration enables low-latency, on-device intelligence without continuous dependence on centralized cloud infrastructure.`,
    `Sustainable green computing strategies are required to optimize energy efficiency and carbon footprints of massive neural network clusters.`,
    `Human-in-the-loop workflows blend computational speed and analytical scale with human empathy, critical judgment, and nuanced ethical discretion.`,
    `In conclusion, ${topicTitle} serves as the definitive cornerstone of technological progress, reshaping scientific discovery, industry, and daily life.`
  ];

  const genericThemes = [
    `${topicTitle} represents a vital subject of contemporary inquiry and strategic importance across modern disciplines.`,
    `A thorough examination of ${topicTitle} reveals foundational principles that govern its practical execution and theoretical framework.`,
    `Historical evolution highlights continuous advancements that have transformed the core methodologies associated with ${topicTitle}.`,
    `Key operational drivers include technological integration, structured workflows, and data-driven decision-making.`,
    `Practical applications of ${topicTitle} span multiple sectors, optimizing efficiency, scalability, and long-term value delivery.`,
    `Critical analysis demonstrates significant benefits while highlighting structural challenges that demand proactive solutions.`,
    `Stakeholder engagement and cross-functional collaboration are critical to achieving sustained success in this domain.`,
    `Quality assurance benchmarks and standard operating procedures provide essential consistency and operational reliability.`,
    `Risk management strategies must address compliance, security, and sustainability considerations comprehensively.`,
    `Innovation within ${topicTitle} accelerates the transition from traditional paradigms toward agile, future-ready implementations.`,
    `Resource optimization and strategic planning ensure maximum return on investment and institutional resilience.`,
    `Continuous education, skills enhancement, and talent development remain foundational to navigating evolving complexities.`,
    `Technological infrastructure must be designed for flexibility, interoperability, and seamless scalability.`,
    `Ethical standards and transparency reinforce public trust, organizational integrity, and social responsibility.`,
    `Global trends indicate increasing harmonization of best practices and regulatory compliance frameworks.`,
    `Case studies and empirical evidence validate the transformative potential of adopting modern approaches to ${topicTitle}.`,
    `Emerging trends point toward greater digital augmentation, automation, and real-time analytical capabilities.`,
    `Collaborative research initiatives foster breakthroughs and address lingering bottlenecks across the ecosystem.`,
    `Long-term sustainability requires balancing rapid expansion with environmental, social, and governance (ESG) priorities.`,
    `In conclusion, strategic mastery of ${topicTitle} equips organizations and individuals to lead sustainable innovation and progress.`
  ];

  const pool = /ai|artificial\s+intelligence/i.test(topicTitle) ? aiThemes : genericThemes;

  while (lines.length < count) {
    const idx = lines.length;
    if (idx < pool.length) {
      lines.push(pool[idx]);
    } else {
      lines.push(`${topicTitle} continues to expand with new innovations, strategic methodologies, and high-impact applications in point ${idx + 1}.`);
    }
  }

  return lines.slice(0, count);
}

// ------------------------------------------------------------
//  3B. WRITE ESSAY / REPORT / ARTICLE IN NOTEPAD & SAVE WITH TITLE
// ------------------------------------------------------------
async function writeDocumentInNotepad(topic, docType = "essay", lengthConstraint = null, sendRecipientTarget = null) {
  try {
    if (!topic) {
      return {
        success: false,
        message: "⚠️ Please specify a topic (e.g. `write an essay on global warming` or `write a report on artificial intelligence`)."
      };
    }

    let cleanTopic = String(topic)
      .replace(/^["']|["']$/g, "")
      .replace(/[?.!,;:]+$/, "")
      .replace(/[\[\]]/g, "")
      .trim();

    if (!cleanTopic) {
      return {
        success: false,
        message: "⚠️ Please specify a valid topic name."
      };
    }

    let normalizedDocType = (docType || "essay").toLowerCase().trim();
    if (/report/i.test(normalizedDocType)) normalizedDocType = "report";
    else if (/article/i.test(normalizedDocType)) normalizedDocType = "article";
    else if (/notes?/i.test(normalizedDocType)) normalizedDocType = "notes";
    else if (/speech/i.test(normalizedDocType)) normalizedDocType = "speech";
    else if (/summary/i.test(normalizedDocType)) normalizedDocType = "summary";
    else normalizedDocType = "essay";

    const docTypeTitle = normalizedDocType.charAt(0).toUpperCase() + normalizedDocType.slice(1);

    let formattedTopicTitle = cleanTopic
      .split(/\s+/)
      .map(w => w.toLowerCase() === "ai" ? "AI" : (w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()))
      .join(" ");

    if (/^(?:ai|artificial\s+intelligence)$/i.test(cleanTopic)) {
      formattedTopicTitle = "Artificial Intelligence (AI)";
    }

    let safeTopicFileName = formattedTopicTitle
      .replace(/[()]/g, "")
      .replace(/[<>:"/\\|?*]/g, "")
      .replace(/\s+/g, " ")
      .trim();

    const fileName = `${docTypeTitle} - ${safeTopicFileName}.txt`;

    const paths = getStandardPaths();
    const desktopDir = paths.desktop || path.join(process.env.USERPROFILE || "C:\\Users\\SHUBHAM", "Desktop");
    if (!fs.existsSync(desktopDir)) {
      try { fs.mkdirSync(desktopDir, { recursive: true }); } catch (_) {}
    }
    const targetFilePath = path.join(desktopDir, fileName);

    console.log(`📝 [ORION OS] Composing ${normalizedDocType} on "${formattedTopicTitle}"${lengthConstraint ? ` (${lengthConstraint})` : ""}${sendRecipientTarget ? ` -> target recipient: "${sendRecipientTarget}"` : ""}...`);

    const targetLineCount = lengthConstraint && /lines?/i.test(lengthConstraint)
      ? parseInt(lengthConstraint.match(/(\d+)\s*lines?/i)?.[1], 10)
      : null;

    // 1. Generate rich document content via Gemini AI with high-speed fallback
    let documentContent = "";
    try {
      let prompt;
      if (targetLineCount) {
        prompt = `You are a distinguished research writer and subject-matter expert.
Compose an in-depth, high-quality, professional ${normalizedDocType} on the topic: "${formattedTopicTitle}".
MANDATORY LENGTH REQUIREMENT:
The user explicitly specified: EXACTLY ${targetLineCount} numbered lines.
You MUST write EXACTLY ${targetLineCount} numbered lines, sequentially numbered from 1 to ${targetLineCount}.
Format:
1. <First complete sentence>
2. <Second complete sentence>
...
${targetLineCount}. <Final concluding sentence>

Rules:
- Do NOT include section headers or markdown formatting.
- Every single numbered line from 1 to ${targetLineCount} must be a complete, well-formulated, insightful sentence.
- You must not stop early or truncate any sentence.`;
      } else {
        const lengthRule = lengthConstraint
          ? `\nCRITICAL LENGTH SPECIFICATION: The user explicitly requested: "${lengthConstraint}". You MUST produce approximately or exactly ${lengthConstraint}.\n`
          : "";

        prompt = `You are a distinguished research writer and subject-matter expert.
Compose a comprehensive, deeply informative, and professional ${normalizedDocType} on the topic: "${formattedTopicTitle}".
${lengthRule}
Formatting guidelines for Notepad (.txt):
- Start with a prominent title header and current date.
- Use clear structural uppercase sections (e.g., [1. INTRODUCTION], [2. CORE THEMES & ANALYSIS], [3. KEY FINDINGS / ARGUMENTS], [4. FUTURE OUTLOOK & IMPLICATIONS], [5. CONCLUSION]).
- Write well-developed, analytical paragraphs with elegant phrasing.
- Avoid markdown symbols like ** or ##; use clean uppercase titles and bullet points (•).`;
      }

      const payload = {
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 2048,
        },
      };

      const aiRes = await executeGeminiRequest(payload);
      documentContent = aiRes?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    } catch (aiErr) {
      console.warn(`⚠️ [ORION OS] Gemini AI request note for ${normalizedDocType}:`, aiErr.message);
    }

    const dateStr = new Date().toLocaleDateString("en-IN", { dateStyle: "long" });

    // Validate and enforce target line count if requested
    if (targetLineCount) {
      const rawLines = (documentContent || "").split(/\r?\n/).map(l => l.trim()).filter(Boolean);
      const extractedLines = [];

      for (const line of rawLines) {
        let cleanLine = line.replace(/^\d+[\.\)]\s*(?:\[\d+\.\s*[^\]]+\]|\d+[\.\)])?\s*/, "").trim();
        // Ignore headers like "[1. INTRODUCTION]" or "1. ARTIFICIAL INTELLIGENCE" or "Date: ..." or truncated fragments like "4"
        if (
          cleanLine &&
          cleanLine.length > 20 &&
          !/^\[\d+\./.test(cleanLine) &&
          !/^(?:date|author|report|essay|title):/i.test(cleanLine) &&
          !/^\d+$/.test(cleanLine)
        ) {
          extractedLines.push(cleanLine);
        }
      }

      let fullLines;
      if (extractedLines.length < targetLineCount) {
        console.log(`⚠️ [ORION OS] Gemini provided ${extractedLines.length}/${targetLineCount} complete lines. Completing all ${targetLineCount} lines with guaranteed rich content...`);
        fullLines = generateGuaranteedNumberedLines(formattedTopicTitle, docTypeTitle, targetLineCount, extractedLines);
      } else {
        fullLines = extractedLines.slice(0, targetLineCount);
      }

      documentContent =
`================================================================================
${docTypeTitle.toUpperCase()}: ${formattedTopicTitle.toUpperCase()} (${targetLineCount} NUMBERED LINES)
Date: ${dateStr}
Author: ShubDeep Labs Orion OS Executive Assistant
================================================================================

${fullLines.map((l, i) => `${i + 1}. ${l}`).join("\n")}

================================================================================
Generated and saved by Orion OS Desktop Automation on your PC.
================================================================================
`;
    } else if (!documentContent || documentContent.trim().length < 80) {
      documentContent = 
`================================================================================
${docTypeTitle.toUpperCase()}: ${formattedTopicTitle.toUpperCase()}
Date: ${dateStr}
Author: ShubDeep Labs Orion OS Executive Assistant
================================================================================

[1. INTRODUCTION & SCOPE]
${cleanTopic} represents an essential topic of modern inquiry, driving substantive discussion
across technology, society, and global innovation. This ${normalizedDocType} examines its primary
foundations, prevailing challenges, and future trajectories.

[2. CORE PRINCIPLES & ANALYSIS]
A systematic analysis of ${cleanTopic} reveals crucial facets:
• Foundational Concepts: Underlying mechanics and theoretical frameworks.
• Practical Relevance: Real-world adoption, performance benchmarks, and industry applications.
• Strategic Value: Opportunities for accelerated efficiency, knowledge synthesis, and scalability.

[3. CRITICAL PERSPECTIVES & IMPACT]
Understanding the multidimensional impact of ${cleanTopic} requires evaluating both its transformative
benefits and the structural bottlenecks it introduces. Addressing these demands rigorous standards,
ethical responsibility, and collaborative development.

[4. STRATEGIC RECOMMENDATIONS]
1. Foster adaptive, transparent guidelines and rigorous quality benchmarks.
2. Promote continuous learning and cross-functional integration.
3. Align technological capability with sustainable and human-centric objectives.

[5. CONCLUSION]
In summary, ${cleanTopic} serves as a catalyst for future evolution. Through diligent execution
and visionary planning, its full potential can be realized for lasting impact.

================================================================================
Generated and saved by Orion OS Desktop Automation on your PC.
================================================================================
`;
    }

    // 2. Save file directly to Desktop with title name
    fs.writeFileSync(targetFilePath, documentContent, "utf-8");
    lastReferencedPath = targetFilePath;
    lastOpenedTarget = targetFilePath;
    lastOpenedApp = "notepad";
    saveOrionSessionState();

    console.log(`💾 [ORION OS] Saved ${normalizedDocType} to: "${targetFilePath}" (${documentContent.length} chars)`);

    // Clean up any old buggy misnamed file if it exists
    const buggyOldPath = path.join(desktopDir, "Report - AI And Send To Mummy.txt");
    if (fs.existsSync(buggyOldPath) && targetFilePath !== buggyOldPath) {
      try { fs.unlinkSync(buggyOldPath); } catch (_) {}
    }

    // 3. Open Notepad with the saved file and bring it to foreground
    const safePsPath = targetFilePath.replace(/'/g, "''");
    const psLaunch = `
Start-Process notepad.exe -ArgumentList '${safePsPath}'
Start-Sleep -Milliseconds 400
Add-Type -AssemblyName Microsoft.VisualBasic -ErrorAction SilentlyContinue
$proc = Get-Process notepad -ErrorAction SilentlyContinue | Select-Object -Last 1
if ($proc) {
    try { [Microsoft.VisualBasic.Interaction]::AppActivate($proc.Id) } catch {}
}
`;
    await runPowerShell(psLaunch);
    console.log(`🖥️ [ORION OS] Notepad launched with "${fileName}" in foreground!`);

    const previewSnippet = documentContent.substring(0, 400).trim();

    return {
      success: true,
      message: (
`📝 *[ORION OS — ${docTypeTitle.toUpperCase()} WRITTEN & OPENED IN NOTEPAD]* ✨💻

• *Topic:* ${formattedTopicTitle}
• *Document Type:* ${docTypeTitle}
• *File Name:* \`${fileName}\`
• *Saved Location:* \`${targetFilePath}\`
• *Status:* Opened on your screen in Notepad and saved with title name! ✅

📄 *Document Preview:*
\`\`\`
${previewSnippet}...
\`\`\`

_Notepad is now open on your PC desktop!_ 🚀`
      ),
      documentContent,
      targetFilePath,
      fileName,
      sendRecipientTarget,
      formattedTopicTitle,
      docTypeTitle,
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not compose document: ${err.message}` };
  }
}

// ------------------------------------------------------------
//  3C. LOCATE FILE ACROSS SYSTEM (DESKTOP, DOWNLOADS, DOCS, PICS)
// ------------------------------------------------------------
function findFileOnSystem(fileQuery, fileTypeHint = null) {
  if (!fileQuery) return null;
  let rawClean = String(fileQuery).trim().replace(/^["']|["']$/g, "").trim();
  if (!rawClean) return null;

  // 1. Direct path check
  if (/^[a-zA-Z]:[\\/]/i.test(rawClean) && fs.existsSync(rawClean) && fs.statSync(rawClean).isFile()) {
    return path.normalize(rawClean);
  }

  const paths = getStandardPaths();

  // Check if query contains folder qualifier
  let preferredDir = null;
  if (/\s+(?:on|in|from)\s+desktop/i.test(rawClean)) preferredDir = paths.desktop;
  else if (/\s+(?:on|in|from)\s+downloads?/i.test(rawClean)) preferredDir = paths.downloads;
  else if (/\s+(?:on|in|from)\s+documents?/i.test(rawClean)) preferredDir = paths.documents;
  else if (/\s+(?:on|in|from)\s+pictures?/i.test(rawClean)) preferredDir = paths.pictures;

  rawClean = rawClean
    .replace(/\s+(?:on|in|from)\s+(?:desktop|downloads?|documents?|pictures?)/i, "")
    .replace(/[\[\]]/g, "")
    .trim();

  const searchDirs = [
    preferredDir,
    path.join("D:", "OneDrive", "Pictures"),
    path.join("D:", "OneDrive", "Desktop"),
    path.join("D:", "OneDrive", "Documents"),
    path.join("D:", "OneDrive"),
    paths.desktop,
    path.join(process.env.USERPROFILE || "C:\\Users\\SHUBHAM", "Desktop"),
    paths.downloads,
    paths.documents,
    paths.pictures,
    paths.screenshots,
    paths.workspace,
  ];

  const uniqueDirs = Array.from(new Set(searchDirs.filter(d => d && fs.existsSync(d))));

  const cleanQ = rawClean.toLowerCase().replace(/[\(\)]/g, " ").trim();
  const qExt = path.extname(cleanQ);
  const qBase = (qExt ? path.basename(cleanQ, qExt) : cleanQ).trim();

  let allowedExts = null;
  if (/^(?:img|image|photo|picture|pic)s?$/i.test(fileTypeHint || "")) {
    allowedExts = [".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif"];
  } else if (/^pdfs?$/i.test(fileTypeHint || "")) {
    allowedExts = [".pdf"];
  } else if (/^(?:doc|document)s?$/i.test(fileTypeHint || "")) {
    allowedExts = [".pdf", ".docx", ".doc", ".txt", ".xlsx", ".pptx"];
  }

  const allFoundFiles = [];

  for (const dir of uniqueDirs) {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isFile()) {
          const fullPath = path.join(dir, entry.name);
          const nameLower = entry.name.toLowerCase();
          const ext = path.extname(nameLower);
          const base = path.basename(nameLower, ext);

          if (allowedExts && !allowedExts.includes(ext) && !qExt) {
            continue;
          }

          let score = 0;

          // Exact full name match
          if (nameLower === cleanQ) {
            score = 100;
          }
          // Exact basename match
          else if (base === qBase || base === cleanQ) {
            score = 90;
          }
          // Basename starts with query
          else if (base.startsWith(qBase)) {
            score = 75;
          }
          // Basename includes query
          else if (base.includes(qBase)) {
            score = 60;
          }
          // Query tokens match words in basename
          else {
            const tokens = qBase.split(/[\s\-_]+/).filter(t => t.length > 1);
            if (tokens.length > 0 && tokens.every(t => base.includes(t))) {
              score = 50;
            }
          }

          if (score > 0) {
            try {
              const mtime = fs.statSync(fullPath).mtimeMs;
              allFoundFiles.push({ path: fullPath, score, mtime });
            } catch (_) {}
          }
        }
      }
    } catch (_) {}
  }

  if (allFoundFiles.length === 0) return null;

  // Sort by score descending, then by newest mtime descending
  allFoundFiles.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.mtime - a.mtime;
  });

  return allFoundFiles[0].path;
}

// ------------------------------------------------------------
//  3D. SELECT FILE / IMAGE / DOC / PDF ON PC & DISPATCH DIRECTLY TO RECIPIENT
// ------------------------------------------------------------
async function selectAndSendFile(fileQuery, recipientTarget, fileTypeHint = null) {
  if (!fileQuery) {
    return { success: false, message: "⚠️ Please specify which file, image, or document to select (e.g. `send file report to mummy`)." };
  }
  if (!recipientTarget) {
    return { success: false, message: "⚠️ Please specify the recipient (e.g. `send file report to mummy`)." };
  }

  console.log(`🔍 [ORION OS] Searching PC for file matching: "${fileQuery}" (hint: ${fileTypeHint || "any"}) to send to "${recipientTarget}"...`);
  const foundPath = findFileOnSystem(fileQuery, fileTypeHint);

  if (foundPath && fs.existsSync(foundPath)) {
    const fileName = path.basename(foundPath);
    const stats = fs.statSync(foundPath);
    const sizeKB = (stats.size / 1024).toFixed(1);

    lastReferencedPath = foundPath;
    lastOpenedTarget = foundPath;
    saveOrionSessionState();

    console.log(`✅ [ORION OS] File located on PC: "${foundPath}" (${sizeKB} KB) -> Selected for dispatch to "${recipientTarget}"`);

    return {
      success: true,
      isFileDispatch: true,
      filePath: foundPath,
      fileName: fileName,
      fileTypeHint: fileTypeHint || "file",
      recipientTarget: recipientTarget,
      message: (
`📁 *[ORION OS — FILE SELECTED & READY FOR WHATSAPP]* ✨💻

• *Selected File:* \`${fileName}\`
• *Path:* \`${foundPath}\`
• *Size:* ${sizeKB} KB
• *Recipient Target:* ${recipientTarget}
• *Status:* Located on your PC and sending directly on WhatsApp! 🚀`
      ),
    };
  } else {
    return {
      success: false,
      message: `⚠️ *[ORION OS]* Could not locate file matching "*${fileQuery}*" in Desktop, Downloads, Documents, or Pictures on your PC.\n👉 Please check the file name or specify its folder (e.g. \`send file notes.txt on desktop to mummy\`).`,
    };
  }
}

// ------------------------------------------------------------
//  3E. LOCATE FOLDER ACROSS SYSTEM (DESKTOP, DOWNLOADS, DOCS, WORKSPACE)
// ------------------------------------------------------------
function findFolderOnSystem(folderQuery) {
  if (!folderQuery) return null;
  let rawClean = String(folderQuery).trim().replace(/^["']|["']$/g, "").trim();
  if (!rawClean) return null;

  // 1. Direct path check
  if (/^[a-zA-Z]:[\\/]/i.test(rawClean) && fs.existsSync(rawClean) && fs.statSync(rawClean).isDirectory()) {
    return path.normalize(rawClean);
  }

  const paths = getStandardPaths();

  // Check if query contains folder qualifier
  let preferredDir = null;
  if (/\s+(?:on|in|from)\s+desktop/i.test(rawClean)) preferredDir = paths.desktop;
  else if (/\s+(?:on|in|from)\s+downloads?/i.test(rawClean)) preferredDir = paths.downloads;
  else if (/\s+(?:on|in|from)\s+documents?/i.test(rawClean)) preferredDir = paths.documents;
  else if (/\s+(?:on|in|from)\s+pictures?/i.test(rawClean)) preferredDir = paths.pictures;

  rawClean = rawClean
    .replace(/\s+(?:on|in|from)\s+(?:desktop|downloads?|documents?|pictures?)/i, "")
    .replace(/^(?:the\s+folder\s+|folder\s+)/i, "")
    .replace(/\s+folder$/i, "")
    .replace(/[\[\]]/g, "")
    .trim();

  const searchDirs = [
    preferredDir,
    path.join("D:", "OneDrive", "Pictures"),
    path.join("D:", "OneDrive", "Desktop"),
    path.join("D:", "OneDrive", "Documents"),
    path.join("D:", "OneDrive"),
    paths.pictures,
    paths.desktop,
    paths.downloads,
    paths.documents,
    path.join(process.env.USERPROFILE || "C:\\Users\\SHUBHAM", "Pictures"),
    path.join(process.env.USERPROFILE || "C:\\Users\\SHUBHAM", "Desktop"),
    path.join(process.env.USERPROFILE || "C:\\Users\\SHUBHAM", "Downloads"),
    path.join(process.env.USERPROFILE || "C:\\Users\\SHUBHAM", "Documents"),
    paths.workspace,
    process.env.USERPROFILE || "C:\\Users\\SHUBHAM",
    "D:\\",
    "E:\\",
  ];

  const uniqueDirs = Array.from(new Set(searchDirs.filter(d => d && fs.existsSync(d))));
  const cleanQ = rawClean.toLowerCase().replace(/[\(\)]/g, " ").trim();

  const allFoundFolders = [];

  for (const dir of uniqueDirs) {
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      for (const entry of entries) {
        if (entry.isDirectory()) {
          const fullPath = path.join(dir, entry.name);
          const nameLower = entry.name.toLowerCase();

          let score = 0;
          if (nameLower === cleanQ) score = 100;
          else if (nameLower.startsWith(cleanQ)) score = 80;
          else if (nameLower.includes(cleanQ)) score = 60;
          else {
            const tokens = cleanQ.split(/[\s\-_]+/).filter(t => t.length > 1);
            if (tokens.length > 0 && tokens.every(t => nameLower.includes(t))) {
              score = 50;
            }
          }

          if (score > 0) {
            try {
              const mtime = fs.statSync(fullPath).mtimeMs;
              allFoundFolders.push({ path: fullPath, score, mtime });
            } catch (_) {}
          }
        }
      }
    } catch (_) {}
  }

  if (allFoundFolders.length === 0) return null;

  allFoundFolders.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return b.mtime - a.mtime;
  });

  return allFoundFolders[0].path;
}

// ------------------------------------------------------------
//  3F. COMPRESS FOLDER TO ZIP ARCHIVE USING POWERSHELL
// ------------------------------------------------------------
// Helper to collect all files in a folder recursively
function getAllFilesInFolder(dirPath, fileList = []) {
  if (!dirPath || !fs.existsSync(dirPath)) return fileList;
  try {
    const entries = fs.readdirSync(dirPath);
    for (const entry of entries) {
      const fullPath = path.join(dirPath, entry);
      try {
        const stat = fs.statSync(fullPath);
        if (stat.isDirectory()) {
          getAllFilesInFolder(fullPath, fileList);
        } else if (stat.isFile()) {
          fileList.push({ path: fullPath, size: stat.size });
        }
      } catch (_) {}
    }
  } catch (_) {}
  return fileList;
}

// ------------------------------------------------------------
//  3F. COMPRESS FOLDER TO ZIP ARCHIVE USING POWERSHELL
// ------------------------------------------------------------
async function compressFolderToZip(folderPath, destinationZip = null, maxPartSizeBytes = 55 * 1024 * 1024) {
  if (!folderPath || !fs.existsSync(folderPath)) {
    throw new Error(`Folder "${folderPath}" does not exist.`);
  }

  const folderName = path.basename(folderPath);
  const paths = getStandardPaths();
  const allFiles = getAllFilesInFolder(folderPath);
  const totalSizeBytes = allFiles.reduce((acc, f) => acc + f.size, 0);

  // If destinationZip was explicitly requested OR total size is within WhatsApp's safe limit (<= 80 MB)
  if (destinationZip || totalSizeBytes <= 80 * 1024 * 1024 || allFiles.length <= 1) {
    let targetZip = destinationZip;
    if (!targetZip) {
      targetZip = path.join(path.dirname(folderPath), `${folderName}.zip`);
      try {
        const probe = path.join(path.dirname(folderPath), `.probe_${Date.now()}`);
        fs.writeFileSync(probe, "");
        fs.unlinkSync(probe);
      } catch (_) {
        targetZip = path.join(paths.desktop || paths.downloads || "C:\\Users\\SHUBHAM\\Desktop", `${folderName}.zip`);
      }
    }

    if (fs.existsSync(targetZip)) {
      try { fs.unlinkSync(targetZip); } catch (_) {}
    }

    const cleanFolder = folderPath.replace(/'/g, "''");
    const cleanZip = targetZip.replace(/'/g, "''");
    const psScript = `$ProgressPreference = 'SilentlyContinue'; Compress-Archive -LiteralPath '${cleanFolder}' -DestinationPath '${cleanZip}' -Force`;

    await new Promise((resolve, reject) => {
      exec(`powershell -NoProfile -Command "${psScript}"`, (err, stdout, stderr) => {
        if (err) return reject(new Error(stderr || err.message));
        resolve(targetZip);
      });
    });

    if (!fs.existsSync(targetZip)) {
      throw new Error("Failed to generate zip file.");
    }
    // Return string for backwards-compatibility or single item array
    return targetZip;
  }

  // Large folder (> 80 MB, e.g. Edge 70 with 209 MB): Partition into standalone zip packages under WhatsApp's 100 MB limit!
  console.log(`📦 [ORION OS] Large folder detected (${(totalSizeBytes / (1024 * 1024)).toFixed(1)} MB). Partitioning into standalone WhatsApp packages (<= 55 MB each)...`);

  const destDir = paths.downloads || paths.desktop || path.dirname(folderPath);
  const batches = [];
  let currentBatch = [];
  let currentBatchSize = 0;

  for (const f of allFiles) {
    if (currentBatch.length > 0 && (currentBatchSize + f.size > maxPartSizeBytes)) {
      batches.push(currentBatch);
      currentBatch = [];
      currentBatchSize = 0;
    }
    currentBatch.push(f);
    currentBatchSize += f.size;
  }
  if (currentBatch.length > 0) {
    batches.push(currentBatch);
  }

  const generatedZips = [];
  const totalParts = batches.length;

  // Fast caching: Check if all part zips already exist from a recent run (< 30 mins ago)
  const existingZips = [];
  let allExist = true;
  for (let i = 0; i < totalParts; i++) {
    const pZip = path.join(destDir, `${folderName} (Part ${i + 1} of ${totalParts}).zip`);
    if (fs.existsSync(pZip)) {
      const stats = fs.statSync(pZip);
      if (stats.size > 1024 && (Date.now() - stats.mtimeMs < 30 * 60 * 1000)) {
        existingZips.push(pZip);
      } else {
        allExist = false;
        break;
      }
    } else {
      allExist = false;
      break;
    }
  }

  if (allExist && existingZips.length === totalParts) {
    console.log(`⚡ [ORION OS] Found ${totalParts} existing freshly generated zip packages. Reusing them directly!`);
    return existingZips;
  }

  for (let i = 0; i < totalParts; i++) {
    const batch = batches[i];
    const partZip = path.join(destDir, `${folderName} (Part ${i + 1} of ${totalParts}).zip`);
    if (fs.existsSync(partZip)) {
      try { fs.unlinkSync(partZip); } catch (_) {}
    }

    const tempFileList = path.join(os.tmpdir(), `orion_batch_${Date.now()}_${i}.txt`);
    fs.writeFileSync(tempFileList, batch.map(b => b.path).join("\r\n"), "utf-8");

    const cleanListPath = tempFileList.replace(/'/g, "''");
    const cleanPartZip = partZip.replace(/'/g, "''");
    const psCmd = `$ProgressPreference = 'SilentlyContinue'; Get-Content -LiteralPath '${cleanListPath}' | Compress-Archive -DestinationPath '${cleanPartZip}' -Force`;

    await new Promise((resolve, reject) => {
      exec(`powershell -NoProfile -Command "${psCmd}"`, (err, stdout, stderr) => {
        try { fs.unlinkSync(tempFileList); } catch (_) {}
        if (err) return reject(new Error(stderr || err.message));
        resolve(partZip);
      });
    });

    if (fs.existsSync(partZip)) {
      generatedZips.push(partZip);
      const partMB = (fs.statSync(partZip).size / (1024 * 1024)).toFixed(1);
      console.log(`✅ [ORION OS] Generated Part ${i + 1}/${totalParts}: "${path.basename(partZip)}" (${partMB} MB)`);
    }
  }

  if (generatedZips.length === 0) {
    throw new Error("Failed to generate partitioned zip files.");
  }

  return generatedZips;
}

// ------------------------------------------------------------
//  3G. ZIP FOLDER ON PC & DISPATCH DIRECTLY TO RECIPIENT
// ------------------------------------------------------------
async function zipAndSendFolder(folderQuery, recipientTarget) {
  if (!folderQuery) {
    return { success: false, message: "⚠️ Please specify which folder to zip and send (e.g. `there is a folder projects so zip it and send to mummy`)." };
  }
  if (!recipientTarget) {
    return { success: false, message: "⚠️ Please specify the recipient (e.g. `there is a folder projects so zip it and send to mummy`)." };
  }

  console.log(`🔍 [ORION OS] Searching PC for folder matching: "${folderQuery}" to zip and send to "${recipientTarget}"...`);
  const foundFolderPath = findFolderOnSystem(folderQuery);

  if (!foundFolderPath || !fs.existsSync(foundFolderPath)) {
    return {
      success: false,
      message: `⚠️ *[ORION OS]* Could not locate folder matching "*${folderQuery}*" in Desktop, Downloads, Documents, or Workspace on your PC.\n👉 Please check the folder name or specify its location (e.g. \`there is a folder projects on desktop so zip it and send to mummy\`).`,
    };
  }

  const folderName = path.basename(foundFolderPath);
  console.log(`📦 [ORION OS] Compressing folder "${foundFolderPath}" into zip archive...`);

  let compressResult = null;
  try {
    compressResult = await compressFolderToZip(foundFolderPath);
  } catch (compressErr) {
    console.error(`⚠️ [ORION OS] Compression failed:`, compressErr.message);
    return {
      success: false,
      message: `⚠️ *[ORION OS ERROR]* Could not compress folder \`${folderName}\`: ${compressErr.message}`,
    };
  }

  const generatedZips = Array.isArray(compressResult) ? compressResult : [compressResult];
  const primaryZip = generatedZips[0];
  const totalZipBytes = generatedZips.reduce((acc, z) => acc + (fs.existsSync(z) ? fs.statSync(z).size : 0), 0);
  const sizeMB = (totalZipBytes / (1024 * 1024)).toFixed(2);
  const sizeFormatted = `${sizeMB} MB`;

  const fileItems = generatedZips.map(z => ({
    filePath: z,
    fileName: path.basename(z),
    sizeBytes: fs.existsSync(z) ? fs.statSync(z).size : 0,
  }));

  lastReferencedPath = primaryZip;
  lastOpenedTarget = primaryZip;
  saveOrionSessionState();

  const isMultiPart = generatedZips.length > 1;
  const dispatchMessage = isMultiPart ? (
`📦 *[ORION OS — FOLDER COMPRESSED & SPLIT FOR WHATSAPP]* ✨💻

• *Folder Name:* \`${folderName}\`
• *Folder Path:* \`${foundFolderPath}\`
• *Total Compressed Size:* ${sizeFormatted}
• *Smart Multi-Part Package:* Split into ${generatedZips.length} standalone zip files (~${(totalZipBytes / generatedZips.length / (1024 * 1024)).toFixed(1)} MB each) to strictly conform to WhatsApp's 100 MB upload limit! ✅
• *Recipient Target:* ${recipientTarget}
• *Status:* Delivering Part 1 through ${generatedZips.length} directly to their WhatsApp chat! 🚀`
  ) : (
`📦 *[ORION OS — FOLDER COMPRESSED & READY FOR WHATSAPP]* ✨💻

• *Folder Name:* \`${folderName}\`
• *Folder Path:* \`${foundFolderPath}\`
• *Zip Archive:* \`${folderName}.zip\`
• *Archive Size:* ${sizeFormatted}
• *Recipient Target:* ${recipientTarget}
• *Status:* Compressed folder into zip and sending directly on WhatsApp! 🚀`
  );

  console.log(`✅ [ORION OS] Folder "${folderName}" prepared into ${generatedZips.length} zip package(s) (${sizeFormatted}) -> Selected for dispatch to "${recipientTarget}"`);

  return {
    success: true,
    isFileDispatch: true,
    isFolderZipDispatch: true,
    filePath: primaryZip,
    filePaths: fileItems,
    fileName: isMultiPart ? `${folderName} (All ${generatedZips.length} Parts).zip` : `${folderName}.zip`,
    sourceFolderPath: foundFolderPath,
    recipientTarget: recipientTarget,
    message: dispatchMessage,
  };
}

// ------------------------------------------------------------
//  4. CREATE DIRECTORY / FOLDER
// ------------------------------------------------------------
async function createFolder(targetPathInput) {
  try {
    const fullPath = resolvePath(targetPathInput, "desktop");
    if (!fs.existsSync(fullPath)) {
      fs.mkdirSync(fullPath, { recursive: true });
    }
    lastReferencedPath = fullPath;
    lastOpenedTarget = fullPath;
    saveOrionSessionState();
    const folderName = path.basename(fullPath);

    console.log(`📁 [ORION OS] Created directory: "${fullPath}"`);

    return {
      success: true,
      message: (
`📁 *[ORION OS — FOLDER CREATED]* ✨✅

• *Folder Name:* \`${folderName}\`
• *Path:* \`${fullPath}\`
• *Status:* Directory ready on your PC! 📂`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not create folder: ${err.message}` };
  }
}

// ------------------------------------------------------------
/**
 * Check if a path is a protected root system directory (Desktop, Downloads, Windows, etc.)
 */
function isProtectedSystemFolder(targetPath) {
  if (!targetPath) return true;
  const raw = String(targetPath).trim().toLowerCase();

  // Reject pronouns and conversational references
  if (["it", "that", "this", "message", "msg", "the message", "sent", "last", "pdf", "invoice", "doc", "document"].includes(raw)) {
    return true;
  }

  const norm = path.normalize(targetPath).toLowerCase().replace(/[\/\\]+$/, "");
  const userProfile = (process.env.USERPROFILE || "C:\\Users\\SHUBHAM").toLowerCase();

  const protectedPaths = [
    userProfile,
    path.join(userProfile, "desktop").toLowerCase(),
    path.join(userProfile, "downloads").toLowerCase(),
    path.join(userProfile, "documents").toLowerCase(),
    path.join(userProfile, "pictures").toLowerCase(),
    path.join(userProfile, "videos").toLowerCase(),
    path.join(userProfile, "music").toLowerCase(),
    path.join(userProfile, "appdata").toLowerCase(),
    "d:\\onedrive",
    "d:\\onedrive\\desktop",
    "d:\\onedrive\\documents",
    "d:\\onedrive\\pictures",
    "c:\\onedrive",
    "c:\\onedrive\\desktop",
    "c:",
    "c:\\",
    "c:\\users",
    "c:\\users\\shubham",
    "c:\\windows",
    "c:\\program files",
    "c:\\program files (x86)",
    "c:\\programdata",
    "d:",
    "d:\\",
    "e:",
    "e:\\",
    "e:\\whatsapp chatbot",
    "e:\\orion",
  ].map(p => path.normalize(p).toLowerCase().replace(/[\/\\]+$/, ""));

  if (protectedPaths.includes(norm)) return true;

  // Block any bare drive root (e.g. C:, D:, E:)
  if (/^[a-z]:\\?$/i.test(norm)) return true;

  // Never allow deleting the main Desktop, Downloads, Documents, Pictures folders
  if (norm.endsWith("\\desktop") || norm.endsWith("\\downloads") || norm.endsWith("\\documents") || norm.endsWith("\\pictures")) {
    const depth = norm.split(/[\/\\]+/).filter(Boolean).length;
    if (depth <= 3) return true;
  }

  return false;
}

// ------------------------------------------------------------
//  5. DELETE ITEM (With Military-Grade Safety Shield)
// ------------------------------------------------------------
async function deleteItem(targetPathInput) {
  try {
    if (!targetPathInput || typeof targetPathInput !== "string") {
      return { success: false, message: `⚠️ *[ORION OS]* No item specified to delete.` };
    }

    const cleanInput = targetPathInput.trim().toLowerCase();
    if (["it", "that", "this", "message", "msg", "the message", "sent", "last", "pdf", "invoice", "doc", "document"].includes(cleanInput)) {
      return {
        success: false,
        message: `⚠️ *[ORION OS NOTICE]* "${targetPathInput}" refers to a sent WhatsApp message or document.\n👉 To recall or delete a sent WhatsApp message, send: \`unsend\` or \`delete message\`.`
      };
    }

    const paths = getStandardPaths();
    let fullPath = resolvePath(targetPathInput, "downloads");

    if (!fs.existsSync(fullPath)) {
      const desktopCandidate = path.join(paths.desktop, targetPathInput);
      if (fs.existsSync(desktopCandidate)) fullPath = desktopCandidate;
    }

    if (!fs.existsSync(fullPath)) {
      return await deleteSpecificFile(targetPathInput);
    }

    // CRITICAL SAFETY SHIELD: Never delete system root folders
    if (isProtectedSystemFolder(fullPath)) {
      console.warn(`🛑 [ORION OS SAFETY SHIELD] Blocked attempt to delete protected system folder: "${fullPath}"`);
      return {
        success: false,
        message: `🛑 *[ORION OS SAFETY SHIELD]* Action Blocked!\n\n• *Target:* \`${fullPath}\`\n• *Reason:* Root system folders (Desktop, Downloads, Documents, Pictures, etc.) are permanently protected from deletion! 🛡️`
      };
    }

    const stats = fs.statSync(fullPath);
    const itemName = path.basename(fullPath);
    const isDir = stats.isDirectory();

    if (isDir) {
      if (isProtectedSystemFolder(fullPath)) {
        return { success: false, message: `🛑 *[ORION OS SAFETY SHIELD]* Cannot delete root folder: \`${fullPath}\`` };
      }
      fs.rmSync(fullPath, { recursive: true, force: true });
    } else {
      fs.unlinkSync(fullPath);
    }

    console.log(`🗑️ [ORION OS] Deleted ${isDir ? 'directory' : 'file'}: "${fullPath}"`);

    return {
      success: true,
      message: (
`🗑️ *[ORION OS — ${isDir ? 'FOLDER' : 'FILE'} DELETED]* ⚡✅

• *Name:* \`${itemName}\`
• *Type:* ${isDir ? 'Folder / Directory' : 'File'}
• *Path:* \`${fullPath}\`
• *Status:* Permanently removed from your PC! 🧹✨`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not delete item: ${err.message}` };
  }
}

// ------------------------------------------------------------
//  6. RENAME / MOVE FILE OR FOLDER
// ------------------------------------------------------------
async function renameItem(oldTargetInput, newTargetInput, history = []) {
  try {
    const paths = getStandardPaths();
    let oldClean = (oldTargetInput || "").trim().replace(/^["']|["']$/g, "");
    let newClean = (newTargetInput || "").trim().replace(/^["']|["']$/g, "");

    // Strip redundant leading "to ", "as ", "into " from newClean if present
    newClean = newClean.replace(/^(?:to|as|into)\s+/i, "").trim();

    // Check if newClean has a trailing location qualifier: e.g. "shubhangi in downloads" -> target name: "shubhangi", location: "downloads"
    let specifiedFolder = null;
    const inLocMatch = newClean.match(/^(.+?)\s+(?:in|on|into|from)\s+(downloads?|desktop|documents?|pictures?|photos?|temp|workspace|[a-zA-Z0-9_ -]+)$/i);
    if (inLocMatch) {
      newClean = inLocMatch[1].trim();
      specifiedFolder = inLocMatch[2].trim().toLowerCase();
    }

    if (!newClean) {
      return { success: false, message: `⚠️ *[ORION OS]* Please specify a new name to rename to.` };
    }

    // Check if oldClean is a context pronoun / reference
    const isContextRef =
      /^(?:that|this|the|my|our)?\s*(?:newly\s+|already\s+|just\s+)?(?:created\s+|new\s+|last\s+|recent\s+)?(?:folder|directory|dir|file|doc|document)$/i.test(oldClean) ||
      /^(?:that|this|it)$/i.test(oldClean) ||
      /^(?:wo|voh|yeh|jo)\s+(?:folder|directory|dir|file)$/i.test(oldClean);

    let oldPath = null;

    if (isContextRef) {
      if (lastReferencedPath && fs.existsSync(lastReferencedPath) && !isProtectedSystemFolder(lastReferencedPath)) {
        oldPath = lastReferencedPath;
      } else {
        const state = loadOrionSessionState();
        if (state && state.lastReferencedPath && fs.existsSync(state.lastReferencedPath) && !isProtectedSystemFolder(state.lastReferencedPath)) {
          oldPath = state.lastReferencedPath;
        }
      }

      if (!oldPath && Array.isArray(history) && history.length > 0) {
        for (let i = history.length - 1; i >= 0; i--) {
          const text = history[i].text || "";
          const pathMatch = text.match(/(?:•\s*\*Path:\*\s*`|Path:\s*`|path:\s*`|"path":\s*")([^`"\n\r]+)/i);
          if (pathMatch && fs.existsSync(pathMatch[1].trim()) && !isProtectedSystemFolder(pathMatch[1].trim())) {
            oldPath = pathMatch[1].trim();
            break;
          }
          const folderCreateMatch = text.match(/(?:create|make)\s+(?:a\s+)?(?:folder|directory)\s+(?:named\s+|called\s+)?(.+)/i);
          if (folderCreateMatch) {
            const resolved = resolvePath(folderCreateMatch[1].trim(), "desktop");
            if (resolved && fs.existsSync(resolved) && !isProtectedSystemFolder(resolved)) {
              oldPath = resolved;
              break;
            }
          }
        }
      }

      // If still not found, check the most recently created or modified subfolder in Pictures, Downloads, or Desktop
      if (!oldPath) {
        const checkBases = [paths.pictures, paths.downloads, paths.desktop];
        let newestCandidate = null;
        let newestMtime = 0;
        for (const base of checkBases) {
          try {
            if (fs.existsSync(base)) {
              const entries = fs.readdirSync(base, { withFileTypes: true });
              for (const entry of entries) {
                if (entry.isDirectory()) {
                  const fullCand = path.join(base, entry.name);
                  if (!isProtectedSystemFolder(fullCand)) {
                    const st = fs.statSync(fullCand);
                    if (st.mtimeMs > newestMtime) {
                      newestMtime = st.mtimeMs;
                      newestCandidate = fullCand;
                    }
                  }
                }
              }
            }
          } catch (e) {}
        }
        // Accept if created/modified within the last 2 hours
        if (newestCandidate && (Date.now() - newestMtime) < 2 * 60 * 60 * 1000) {
          oldPath = newestCandidate;
          console.log(`📁 [ORION OS] Found most recently created/modified folder: "${oldPath}"`);
        }
      }
    }

    if (!oldPath && specifiedFolder) {
      const strippedOld = oldClean.replace(/^(?:folder|file|directory|dir)\s+/i, "").replace(/\s+(?:folder|directory|dir)$/i, "").trim();
      const folderCandidate = resolvePath(`${strippedOld} in ${specifiedFolder}`);
      if (folderCandidate && fs.existsSync(folderCandidate) && !isProtectedSystemFolder(folderCandidate)) {
        oldPath = folderCandidate;
      }
    }

    if (!oldPath) {
      // Strip folder / file prefixes from name: e.g. "folder Good Night" -> "Good Night"
      const strippedOld = oldClean.replace(/^(?:folder|file|directory|dir)\s+/i, "").replace(/\s+(?:folder|directory|dir)$/i, "").trim();

      const candidates = [
        oldClean,
        strippedOld,
        resolvePath(oldClean, "pictures"),
        resolvePath(strippedOld, "pictures"),
        resolvePath(oldClean, "downloads"),
        resolvePath(strippedOld, "downloads"),
        resolvePath(oldClean, "desktop"),
        resolvePath(strippedOld, "desktop"),
        resolvePath(oldClean, "documents"),
        resolvePath(strippedOld, "documents"),
      ];

      if (lastReferencedPath) {
        try {
          const refParent = fs.statSync(lastReferencedPath).isDirectory() ? path.dirname(lastReferencedPath) : path.dirname(lastReferencedPath);
          candidates.push(path.join(refParent, oldClean));
          candidates.push(path.join(refParent, strippedOld));
        } catch (e) {}
      }

      candidates.push(path.join(paths.pictures, oldClean));
      candidates.push(path.join(paths.pictures, strippedOld));
      candidates.push(path.join(paths.downloads, oldClean));
      candidates.push(path.join(paths.downloads, strippedOld));
      candidates.push(path.join(paths.desktop, oldClean));
      candidates.push(path.join(paths.desktop, strippedOld));
      candidates.push(path.join(paths.documents, oldClean));
      candidates.push(path.join(paths.documents, strippedOld));
      candidates.push(path.join(paths.workspace, oldClean));
      candidates.push(path.join(paths.workspace, strippedOld));

      for (const cand of candidates) {
        if (cand && fs.existsSync(cand) && !isProtectedSystemFolder(cand)) {
          oldPath = cand;
          break;
        }
      }
    }

    if (!oldPath || !fs.existsSync(oldPath)) {
      return { success: false, message: `⚠️ *[ORION OS]* Could not find source item: \`${oldClean}\` on your PC.` };
    }

    if (isProtectedSystemFolder(oldPath)) {
      return {
        success: false,
        message: `⚠️ *[ORION OS]* Cannot rename system directory (\`${path.basename(oldPath)}\`). Please specify a custom folder or file.`
      };
    }

    const isDir = fs.statSync(oldPath).isDirectory();
    const parentDir = path.dirname(oldPath);
    let newPath = newClean;
    if (!path.isAbsolute(newPath)) {
      newPath = path.join(parentDir, newClean);
    }

    fs.renameSync(oldPath, newPath);
    lastReferencedPath = newPath;
    lastOpenedTarget = newPath;
    saveOrionSessionState();

    console.log(`✏️ [ORION OS] Renamed ${isDir ? 'directory' : 'file'}: "${oldPath}" -> "${newPath}"`);

    return {
      success: true,
      message: (
`✏️ *[ORION OS — RENAMED SUCCESSFULLY]* ⚡✅

• *From:* \`${path.basename(oldPath)}\`
• *To:* \`${path.basename(newPath)}\`
• *Type:* ${isDir ? 'Folder / Directory' : 'File'}
• *Path:* \`${newPath}\`

_${isDir ? 'Folder' : 'File'} renamed on your PC!_ 🚀`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not rename item: ${err.message}` };
  }
}

// ------------------------------------------------------------
//  7. READ FILE CONTENT
// ------------------------------------------------------------
async function readFileContent(targetPathInput) {
  try {
    const paths = getStandardPaths();
    let fullPath = resolvePath(targetPathInput, "desktop");
    if (!fs.existsSync(fullPath)) {
      const downloadsCandidate = path.join(paths.downloads, targetPathInput);
      if (fs.existsSync(downloadsCandidate)) fullPath = downloadsCandidate;
    }

    if (!fs.existsSync(fullPath)) {
      return { success: false, message: `⚠️ *[ORION OS]* File \`${targetPathInput}\` not found.` };
    }

    const stats = fs.statSync(fullPath);
    if (stats.size > 2 * 1024 * 1024) {
      return { success: false, message: `⚠️ File is too large to read over WhatsApp (${(stats.size / (1024 * 1024)).toFixed(1)} MB).` };
    }

    const content = fs.readFileSync(fullPath, "utf-8");
    const preview = content.substring(0, 1500);

    return {
      success: true,
      message: (
`📖 *[ORION OS — FILE CONTENT: ${path.basename(fullPath)}]* 📄

\`\`\`
${preview || "(Empty file)"}
\`\`\`
${content.length > 1500 ? `\n_(Showing first 1500 of ${content.length} characters)_` : ''}`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not read file: ${err.message}` };
  }
}

// ------------------------------------------------------------
//  8. LIST DIRECTORY CONTENTS
// ------------------------------------------------------------
async function listDirectory(targetPathInput) {
  try {
    const fullPath = resolvePath(targetPathInput || "desktop", "desktop");
    if (!fs.existsSync(fullPath)) {
      return { success: false, message: `⚠️ *[ORION OS]* Directory \`${fullPath}\` not found.` };
    }

    const items = fs.readdirSync(fullPath);
    if (items.length === 0) {
      return { success: true, message: `📂 *[ORION OS — ${path.basename(fullPath).toUpperCase()}]* Folder is currently empty.` };
    }

    const formatted = items.slice(0, 20).map(item => {
      try {
        const itemStat = fs.statSync(path.join(fullPath, item));
        const icon = itemStat.isDirectory() ? "📁" : "📄";
        const sizeStr = itemStat.isDirectory() ? "" : ` (${(itemStat.size / 1024).toFixed(1)} KB)`;
        return `${icon} \`${item}\`${sizeStr}`;
      } catch (e) {
        return `• \`${item}\``;
      }
    }).join("\n");

    const moreStr = items.length > 20 ? `\n...and ${items.length - 20} more items` : "";

    return {
      success: true,
      message: (
`📂 *[ORION OS — FILES IN ${path.basename(fullPath).toUpperCase()} (${items.length})]* 📋

${formatted}${moreStr}

• *Path:* \`${fullPath}\``
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not list directory: ${err.message}` };
  }
}

// ------------------------------------------------------------
//  9. SEARCH FILES ON PC
// ------------------------------------------------------------
async function searchFiles(query, baseDir = "C:\\Users\\SHUBHAM") {
  try {
    const psScript = `
      Get-ChildItem -Path "${baseDir}" -Filter "*${query}*" -Recurse -Depth 3 -ErrorAction SilentlyContinue | Select-Object -First 10 -Property FullName, Length | Format-Table -AutoSize
    `;
    const res = await runPowerShell(psScript);
    return {
      success: true,
      message: (
`🔍 *[ORION OS — SEARCH RESULTS FOR "${query}"]* 🔎

\`\`\`
${res.output || "No matching files found within search depth."}
\`\`\`
`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ Search error: ${err.message}` };
  }
}

// ------------------------------------------------------------
//  10. CLEAR FOLDER FILES (Downloads, Temp, etc.)
// ------------------------------------------------------------
async function clearFolderFiles(folderKeyOrPath) {
  const paths = getStandardPaths();
  let targetPath = paths[folderKeyOrPath] || getStandardPath(folderKeyOrPath);
  if (!targetPath && fs.existsSync(folderKeyOrPath)) targetPath = folderKeyOrPath;
  if (!targetPath) targetPath = paths.downloads;

  const folderName = path.basename(targetPath);

  try {
    if (!fs.existsSync(targetPath)) {
      return { success: false, message: `⚠️ Directory \`${targetPath}\` does not exist.` };
    }

    const items = fs.readdirSync(targetPath);
    if (items.length === 0) {
      return {
        success: true,
        message: `📂 *[ORION OS — ${folderName.toUpperCase()} FOLDER ALREADY EMPTY]* 🧹✨\n\n• *Location:* \`${targetPath}\`\n• *Status:* There are no files to delete.`
      };
    }

    const deletedItems = [];
    let totalBytesFreed = 0;

    for (const item of items) {
      const fullPath = path.join(targetPath, item);
      try {
        const stats = fs.statSync(fullPath);
        totalBytesFreed += stats.size || 0;
        if (stats.isDirectory()) {
          fs.rmSync(fullPath, { recursive: true, force: true });
        } else {
          fs.unlinkSync(fullPath);
        }
        deletedItems.push(item);
      } catch (e) {}
    }

    const freedMB = (totalBytesFreed / (1024 * 1024)).toFixed(2);
    const deletedList = deletedItems.slice(0, 10).map(f => `  • ${f}`).join("\n");
    const moreCount = deletedItems.length > 10 ? `\n  • ...and ${deletedItems.length - 10} more` : "";

    console.log(`🗑️ [ORION OS DISK DELETE] Deleted ${deletedItems.length} files from ${targetPath} (${freedMB} MB freed)`);

    return {
      success: true,
      message: (
`🗑️ *[ORION OS — ${folderName.toUpperCase()} FOLDER CLEARED]* ⚡✅

• *Location:* \`${targetPath}\`
• *Files Deleted:* ${deletedItems.length} items
• *Disk Space Reclaimed:* ${freedMB} MB
${deletedItems.length > 0 ? `\n📋 *Deleted Items:*\n${deletedList}${moreCount}` : ''}

_All files have been permanently deleted from your PC!_ 🧹✨`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS ERROR]* Could not clear folder: ${err.message}` };
  }
}

function getStandardPath(folderKey) {
  const paths = getStandardPaths();
  const lower = (folderKey || "").toLowerCase();
  if (lower.includes("download")) return paths.downloads;
  if (lower.includes("document") || lower.includes("doc")) return paths.documents;
  if (lower.includes("desktop")) return paths.desktop;
  if (lower.includes("screenshot") || lower.includes("screen shot")) return paths.screenshots;
  if (lower.includes("picture") || lower.includes("photo")) return paths.pictures;
  if (lower.includes("temp") || lower.includes("cache")) return paths.temp;
  return null;
}

// ------------------------------------------------------------
//  11. HARDWARE, SCREENSHOT & APP CONTROLLERS
// ------------------------------------------------------------
async function clearRecycleBin() {
  try {
    const psScript = `Clear-RecycleBin -Force -ErrorAction SilentlyContinue; Write-Output "SUCCESS"`;
    await runPowerShell(psScript);
    return {
      success: true,
      message: (
`🗑️ *[ORION OS — RECYCLE BIN CLEARED]* ⚡✅

• *Action:* Recycle Bin emptied successfully
• *Target:* Local Host PC (${os.hostname()})
• *Status:* Cleaned & disk space reclaimed! 🧹✨

_All deleted items have been permanently purged from disk._`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ Could not clear Recycle Bin: ${err.message}` };
  }
}

async function getPCStatus() {
  try {
    const totalMemGB = (os.totalmem() / (1024 ** 3)).toFixed(1);
    const freeMemGB = (os.freemem() / (1024 ** 3)).toFixed(1);
    const usedMemGB = (totalMemGB - freeMemGB).toFixed(1);
    const memPercent = Math.round((usedMemGB / totalMemGB) * 100);
    const uptimeHrs = (os.uptime() / 3600).toFixed(1);
    const cpus = os.cpus();
    const cpuModel = cpus.length > 0 ? cpus[0].model.trim() : "Unknown CPU";

    const psStats = `
      $drive = Get-PSDrive C -ErrorAction SilentlyContinue
      $diskStr = if ($drive) {
        $f = [math]::Round($drive.Free / 1GB, 1)
        $u = [math]::Round($drive.Used / 1GB, 1)
        $t = [math]::Round(($drive.Free + $drive.Used) / 1GB, 1)
        "$f|$u|$t"
      } else { "N/A" }

      $battery = Get-CimInstance -ClassName Win32_Battery -ErrorAction SilentlyContinue
      $batStr = if ($battery) {
        $p = $battery.EstimatedChargeRemaining
        $status = if ($battery.BatteryStatus -eq 2) { "Charging ⚡" } else { "Discharging 🔋" }
        "$p% ($status)"
      } else { "Plugged In / Desktop (AC)" }

      Write-Output "$diskStr---$batStr"
    `;

    const res = await runPowerShell(psStats);
    let diskText = "• *Storage (C:):* Ready";
    let batteryText = "• *Power:* Plugged In / AC";

    if (res.success && res.output.includes("---")) {
      const [diskPart, batPart] = res.output.split("---");
      if (diskPart && diskPart.includes("|")) {
        const [freeGB, usedGB, totalGB] = diskPart.split("|");
        const diskUsedPercent = Math.round((parseFloat(usedGB) / parseFloat(totalGB)) * 100);
        diskText = `• *Storage (C:):* ${freeGB} GB free of ${totalGB} GB (${diskUsedPercent}% used)`;
      }
      if (batPart) batteryText = `• *Battery:* ${batPart.trim()}`;
    }

    return {
      success: true,
      message: (
`💻 *[ORION OS — PC SYSTEM STATUS]* 📊✨

• *Host Name:* ${os.hostname()}
• *Platform:* ${os.type()} ${os.release()} (${os.arch()})
• *Processor:* ${cpuModel} (${cpus.length} Cores)
• *RAM Usage:* ${usedMemGB} GB / ${totalMemGB} GB (${memPercent}% Used)
${diskText}
${batteryText}
• *System Uptime:* ${uptimeHrs} hours
• *Authority:* Full Administrator / Unconstrained Access 👑🚀`
      )
    };
  } catch (err) {
    return { success: false, message: `⚠️ System status error: ${err.message}` };
  }
}

async function lockPC() {
  try {
    exec("rundll32.exe user32.dll,LockWorkStation");
    return { success: true, message: `🔒 *[ORION OS — WORKSTATION LOCKED]* ⚡\n\n• *Host:* ${os.hostname()} locked.` };
  } catch (err) {
    return { success: false, message: `⚠️ Lock error: ${err.message}` };
  }
}

let lastCapturedScreenshotPath = null;

async function captureDesktopScreenshot(openImmediately = false, mode = "full") {
  const paths = getStandardPaths();
  const userProfile = process.env.USERPROFILE || "C:\\Users\\SHUBHAM";
  let targetDir = paths.screenshots;
  if (!targetDir || !fs.existsSync(targetDir)) {
    targetDir = path.join(userProfile, "Pictures", "Screenshots");
  }
  try {
    if (!fs.existsSync(targetDir)) {
      fs.mkdirSync(targetDir, { recursive: true });
    }
  } catch (e) {}

  const now = new Date();
  const timePad = (n) => String(n).padStart(2, "0");
  const stamp = `${now.getFullYear()}-${timePad(now.getMonth() + 1)}-${timePad(now.getDate())}_${timePad(now.getHours())}-${timePad(now.getMinutes())}-${timePad(now.getSeconds())}`;
  const fileName = `Screenshot_${stamp}.png`;
  const savedPath = path.join(targetDir, fileName);
  const tempFallback = path.join(os.tmpdir(), "orion_last_screenshot.png");

  try {
    const psScript = `
      Add-Type -AssemblyName System.Windows.Forms,System.Drawing
      $mode = "${mode}"
      if ($mode -eq "active_window") {
        $def = @"
        using System;
        using System.Runtime.InteropServices;
        using System.Drawing;
        public class ActiveWinRect {
            [DllImport("user32.dll")]
            public static extern IntPtr GetForegroundWindow();
            [DllImport("user32.dll")]
            public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
            [StructLayout(LayoutKind.Sequential)]
            public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
            public static Rectangle GetRect() {
                IntPtr hWnd = GetForegroundWindow();
                RECT r;
                if (hWnd != IntPtr.Zero && GetWindowRect(hWnd, out r)) {
                    int w = r.Right - r.Left;
                    int h = r.Bottom - r.Top;
                    if (w > 50 && h > 50) return new Rectangle(r.Left, r.Top, w, h);
                }
                return System.Windows.Forms.Screen.PrimaryScreen.Bounds;
            }
        }
"@
        Add-Type -TypeDefinition $def
        $b = [ActiveWinRect]::GetRect()
      } elseif ($mode -like "monitor_*") {
        $idx = [int]($mode -replace "monitor_","") - 1
        $screens = [System.Windows.Forms.Screen]::AllScreens
        if ($idx -ge 0 -and $idx -lt $screens.Length) {
            $b = $screens[$idx].Bounds
        } else {
            $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
        }
      } else {
        $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      }
      $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
      $g = [System.Drawing.Graphics]::FromImage($bmp)
      $g.CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
      $bmp.Save("${savedPath.replace(/\\/g, "\\\\")}", [System.Drawing.Imaging.ImageFormat]::Png)
      $bmp.Save("${tempFallback.replace(/\\/g, "\\\\")}", [System.Drawing.Imaging.ImageFormat]::Png)
      $g.Dispose()
      $bmp.Dispose()
      Write-Output "CAPTURED"
    `;

    const res = await runPowerShell(psScript);
    const chosenPath = fs.existsSync(savedPath) ? savedPath : (fs.existsSync(tempFallback) ? tempFallback : null);

    if (chosenPath) {
      lastCapturedScreenshotPath = chosenPath;
      lastOpenedApp = "photos";
      const buffer = fs.readFileSync(chosenPath);

      if (openImmediately) {
        try { exec(`start "" "${chosenPath}"`); } catch (e) {}
      }

      return {
        success: true,
        isImage: true,
        imageBuffer: buffer,
        filePath: chosenPath,
        caption: `🖥️ *[ORION OS — DESKTOP SCREENSHOT]* 📸✨\n\n• *Host:* ${os.hostname()}\n• *Time:* ${now.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata" })}\n• *File:* \`${path.basename(chosenPath)}\`${openImmediately ? " (Opened in viewer)" : ""}`
      };
    }
    return { success: false, message: `⚠️ Could not capture screen.` };
  } catch (err) {
    return { success: false, message: `⚠️ Screenshot error: ${err.message}` };
  }
}

/**
 * Reliably opens a directory in Windows File Explorer and forces the window
 * to the foreground on the user's desktop (even over full-screen browser/desktop apps).
 */
async function launchFolderInExplorer(folderPath) {
  if (!folderPath) return false;
  try {
    const cleanPath = path.normalize(folderPath);
    const scriptPath = path.join(__dirname, 'launchExplorer.ps1');

    console.log(`📂 [ORION OS] Launching File Explorer via launchExplorer.ps1: "${cleanPath}"`);
    await new Promise((resolve) => {
      exec(`powershell -NoProfile -ExecutionPolicy Bypass -File "${scriptPath}" -TargetFolder "${cleanPath}"`, (err, stdout, stderr) => {
        if (err) {
          console.error(`[ORION OS] launchExplorer script error:`, err.message, stderr);
          try { exec(`explorer.exe "${cleanPath}"`); } catch (_) {}
        } else {
          console.log(`📂 [ORION OS] Explorer window focused successfully on desktop.`);
        }
        resolve();
      });
    });
    return true;
  } catch (err) {
    console.warn(`[ORION OS] Fallback folder open via explorer.exe:`, err.message);
    try {
      exec(`explorer.exe "${folderPath}"`);
    } catch (_) {}
    return false;
  }
}

/**
 * Open the most recently captured screenshot or find the latest screenshot on the PC
 */
async function openLastScreenshot() {
  console.log(`🖼️ [ORION OS] Resolving latest screenshot to open...`);
  let targetFile = null;

  // 1. In-memory tracked screenshot from current session
  if (lastCapturedScreenshotPath && fs.existsSync(lastCapturedScreenshotPath)) {
    targetFile = lastCapturedScreenshotPath;
  }

  // 2. Fixed fallback screenshot in Temp
  if (!targetFile) {
    const fixedTemp = path.join(os.tmpdir(), "orion_last_screenshot.png");
    if (fs.existsSync(fixedTemp)) {
      targetFile = fixedTemp;
    }
  }

  // 3. Scan candidate screenshot directories across PC for newest screenshot file
  if (!targetFile) {
    const paths = getStandardPaths();
    const userProfile = process.env.USERPROFILE || "C:\\Users\\SHUBHAM";
    const candidateFolders = [
      paths.screenshots,
      path.join(userProfile, "Pictures", "Screenshots"),
      path.join("D:", "OneDrive", "Pictures", "Screenshots"),
      path.join(userProfile, "OneDrive", "Pictures", "Screenshots"),
      path.join(userProfile, "Pictures"),
      path.join("D:", "OneDrive", "Pictures"),
      paths.desktop,
      paths.downloads,
    ].filter((f, idx, self) => f && fs.existsSync(f) && self.indexOf(f) === idx);

    let newestTime = 0;
    let newestPath = null;
    const isImageExt = (ext) => /\.(png|jpe?g|bmp|webp)$/i.test(ext);

    for (const folder of candidateFolders) {
      try {
        const files = fs.readdirSync(folder);
        const isScreenshotsDir = /screenshots?/i.test(path.basename(folder));
        for (const file of files) {
          const ext = path.extname(file);
          if (!isImageExt(ext)) continue;

          const fullPath = path.join(folder, file);
          try {
            const stat = fs.statSync(fullPath);
            if (stat.isDirectory()) continue;

            const isMatch = isScreenshotsDir || /screenshot|scrrenshot|screen_shot|snip|capture|orion_screen/i.test(file);
            if (isMatch && stat.mtimeMs > newestTime) {
              newestTime = stat.mtimeMs;
              newestPath = fullPath;
            }
          } catch (e) {}
        }
      } catch (e) {}
    }

    if (newestPath) {
      targetFile = newestPath;
    }
  }

  // 4. Open screenshot if found
  if (targetFile && fs.existsSync(targetFile)) {
    lastCapturedScreenshotPath = targetFile;
    lastOpenedApp = "photos";
    console.log(`🖼️ [ORION OS] Launching screenshot in default viewer: "${targetFile}"`);
    exec(`start "" "${targetFile}"`);
    const fileName = path.basename(targetFile);
    return {
      success: true,
      message: `🖼️ *[ORION OS — SCREENSHOT OPENED]* 📸\n\n• Opened **${fileName}** in default photo viewer!\n• *Location:* \`${targetFile}\` ✅`
    };
  }

  // 5. If no file found, open Screenshots folder in Explorer
  const paths = getStandardPaths();
  if (fs.existsSync(paths.screenshots)) {
    lastOpenedApp = "explorer";
    await launchFolderInExplorer(paths.screenshots);
    return {
      success: true,
      message: `📂 *[ORION OS]* No recent screenshot found. Opened **Screenshots folder** on your PC! 📁`
    };
  }

  return {
    success: false,
    message: `⚠️ *[ORION OS]* No screenshots found on PC. Say *"take screenshot"* to capture one first!`
  };
}

/**
 * Launch an application using Windows Search flow (Win + S -> Type App Name -> Enter)
 */
async function launchAppViaWindowsSearch(appName, customMessage = null) {
  const cleanAppName = (appName || "").replace(/["'`$\\]/g, "").trim();
  lastOpenedApp = cleanAppName;
  console.log(`🔍 [ORION OS] Launching "${cleanAppName}" via Windows Search flow (Win+S -> Type -> Enter)...`);

  const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$def = @"
using System;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

public class WinSearchLauncher {
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    private const byte VK_LWIN = 0x5B;
    private const byte VK_S = 0x53;
    private const byte VK_RETURN = 0x0D;
    private const uint KEYEVENTF_KEYUP = 0x0002;

    public static void OpenAppViaSearch(string appName) {
        // 1. Open Windows Search (Win + S)
        keybd_event(VK_LWIN, 0, 0, UIntPtr.Zero);
        keybd_event(VK_S, 0, 0, UIntPtr.Zero);
        Thread.Sleep(60);
        keybd_event(VK_S, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        keybd_event(VK_LWIN, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);

        // 2. Wait for Windows Search input to gain focus
        Thread.Sleep(600);

        // 3. Type application name
        SendKeys.SendWait(appName);

        // 4. Wait for Windows Search indexing & top result highlight
        Thread.Sleep(800);

        // 5. Press Enter to launch
        keybd_event(VK_RETURN, 0, 0, UIntPtr.Zero);
        Thread.Sleep(60);
        keybd_event(VK_RETURN, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
    }
}
"@
if (-not ([System.Management.Automation.PSTypeName]'WinSearchLauncher').Type) {
    Add-Type -TypeDefinition $def -ReferencedAssemblies System.Windows.Forms
}
[WinSearchLauncher]::OpenAppViaSearch("${cleanAppName}")
Write-Output "LAUNCHED"
`;

  try {
    const res = await runPowerShell(psScript);
    if (res.success || (res.output && res.output.includes("LAUNCHED"))) {
      return {
        success: true,
        message: customMessage || `🚀 *[ORION OS]* Opened **${cleanAppName}** via Windows Search! ✅`,
      };
    } else {
      exec(`start "" "${cleanAppName}"`);
      return {
        success: true,
        message: customMessage || `🚀 *[ORION OS]* Launched **${cleanAppName}**! ✅`,
      };
    }
  } catch (err) {
    exec(`start "" "${cleanAppName}"`);
    return {
      success: true,
      message: customMessage || `🚀 *[ORION OS]* Launched **${cleanAppName}**! ✅`,
    };
  }
}

/**
 * Send custom global hotkey combinations (e.g. Ctrl + Alt + X, Ctrl + Alt + C)
 */
async function sendHotkey(combo) {
  const clean = (combo || "").toLowerCase().replace(/\s+/g, "");
  let psCode = "";

  if (clean === "ctrl+alt+x" || clean === "ctrlaltx") {
    // Ctrl + Alt + X (YouTube)
    psCode = `
      keybd_event(0x11, 0, 0, UIntPtr.Zero);
      keybd_event(0x12, 0, 0, UIntPtr.Zero);
      keybd_event(0x58, 0, 0, UIntPtr.Zero);
      Thread.Sleep(80);
      keybd_event(0x58, 0, 2, UIntPtr.Zero);
      keybd_event(0x12, 0, 2, UIntPtr.Zero);
      keybd_event(0x11, 0, 2, UIntPtr.Zero);
    `;
  } else if (clean === "ctrl+alt+c" || clean === "ctrlaltc") {
    // Ctrl + Alt + C (File Explorer)
    psCode = `
      keybd_event(0x11, 0, 0, UIntPtr.Zero);
      keybd_event(0x12, 0, 0, UIntPtr.Zero);
      keybd_event(0x43, 0, 0, UIntPtr.Zero);
      Thread.Sleep(80);
      keybd_event(0x43, 0, 2, UIntPtr.Zero);
      keybd_event(0x12, 0, 2, UIntPtr.Zero);
      keybd_event(0x11, 0, 2, UIntPtr.Zero);
    `;
  }

  if (psCode) {
    const script = `
Add-Type -AssemblyName System.Windows.Forms
$def = @"
using System;
using System.Runtime.InteropServices;
using System.Threading;

public class CustomHotkeyTrigger {
    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);

    public static void Trigger() {
        ${psCode}
    }
}
"@
if (-not ([System.Management.Automation.PSTypeName]'CustomHotkeyTrigger').Type) {
    Add-Type -TypeDefinition $def -ReferencedAssemblies System.Windows.Forms
}
[CustomHotkeyTrigger]::Trigger()
`;
    await runPowerShell(script);
  }
}

async function openItem(itemTarget, history = []) {
  const target = (itemTarget || "").trim();
  const lower = target.toLowerCase();

  // Back to work routine alias
  if (/^(?:back\s+to\s+work|work\s+mode|back\s+to\s+work\s+mode)$/i.test(lower)) {
    return await handleBackToWorkRoutine();
  }

  // 0. Pronoun & Context Memory Reference Resolution
  // e.g. "that folder", "this folder", "the folder", "created folder", "that created folder", "the created folder",
  // "newly created folder", "last folder", "recent folder", "that directory", "it", "that", "this",
  // "that file", "this file", "the file", "created file", "jo folder banaya", "wo folder"
  const isContextFolderRef =
    /^(?:that|this|the|my|our)?\s*(?:newly\s+|already\s+|just\s+)?(?:created\s+|new\s+|last\s+|recent\s+)?(?:folder|directory|dir)$/i.test(lower) ||
    /^(?:folder|directory|dir)$/i.test(lower) ||
    /^(?:that|this|it)$/i.test(lower) ||
    /^(?:wo|voh|yeh|jo)\s+(?:folder|directory|dir)$/i.test(lower) ||
    /(?:jo\s+folder\s+(?:banaya|create\s+kiya)|bana\s+hua\s+folder|banaya\s+hua\s+folder)/i.test(lower);

  const isContextFileRef =
    /^(?:that|this|the)?\s*(?:newly\s+|already\s+|just\s+)?(?:created\s+|new\s+|last\s+|recent\s+)?(?:file|doc|document)$/i.test(lower);

  if (isContextFolderRef || isContextFileRef) {
    let targetPath = lastReferencedPath;

    // Check saved state if memory is empty
    if (!targetPath || !fs.existsSync(targetPath)) {
      const state = loadOrionSessionState();
      if (state && state.lastReferencedPath && fs.existsSync(state.lastReferencedPath)) {
        targetPath = state.lastReferencedPath;
        lastReferencedPath = targetPath;
      }
    }

    // Check conversation history if still empty
    if ((!targetPath || !fs.existsSync(targetPath)) && Array.isArray(history) && history.length > 0) {
      for (let i = history.length - 1; i >= 0; i--) {
        const text = history[i].text || "";
        const pathMatch = text.match(/(?:•\s*\*Path:\*\s*`|Path:\s*`|path:\s*`|"path":\s*")([^`"\n\r]+)/i);
        if (pathMatch && fs.existsSync(pathMatch[1].trim())) {
          targetPath = pathMatch[1].trim();
          lastReferencedPath = targetPath;
          break;
        }
        const folderCreateMatch = text.match(/(?:create|make)\s+(?:a\s+)?(?:folder|directory)\s+(?:named\s+|called\s+)?(.+)/i);
        if (folderCreateMatch) {
          const resolved = resolvePath(folderCreateMatch[1].trim(), "desktop");
          if (resolved && fs.existsSync(resolved)) {
            targetPath = resolved;
            lastReferencedPath = targetPath;
            break;
          }
        }
      }
    }

    if (targetPath && fs.existsSync(targetPath)) {
      const stats = fs.statSync(targetPath);
      if (stats.isDirectory()) {
        lastOpenedApp = "explorer";
        lastOpenedTarget = targetPath;
        lastReferencedPath = targetPath;
        saveOrionSessionState();
        console.log(`📂 [ORION OS] Opened folder in File Explorer: "${targetPath}"`);
        await launchFolderInExplorer(targetPath);
        return {
          success: true,
          message: `📂 *[ORION OS]* Opened folder **${path.basename(targetPath)}** (\`${targetPath}\`) on your PC! 📁✅`
        };
      } else {
        lastOpenedApp = path.basename(targetPath);
        lastOpenedTarget = targetPath;
        lastReferencedPath = targetPath;
        saveOrionSessionState();
        console.log(`📄 [ORION OS] Opened file: "${targetPath}"`);
        exec(`start "" "${targetPath}"`);
        return {
          success: true,
          message: `📄 *[ORION OS]* Opened file **${path.basename(targetPath)}** (\`${targetPath}\`)! 🚀✅`
        };
      }
    }

    if (isContextFolderRef) {
      const paths = getStandardPaths();
      const defaultFolder = lastOpenedTarget && fs.existsSync(lastOpenedTarget) ? lastOpenedTarget : paths.downloads;
      if (fs.existsSync(defaultFolder)) {
        await launchFolderInExplorer(defaultFolder);
        return {
          success: true,
          message: `📂 *[ORION OS]* Opened folder **${path.basename(defaultFolder)}** (\`${defaultFolder}\`) on your PC! 📁✅`
        };
      }
    }
  }

  // Check if target explicitly refers to a folder name or file on disk
  const isExplicitFolderMention =
    /(?:^|\s)(?:folder|directory|dir)(?:$|\s)/i.test(target) &&
    !/^(?:downloads?|desktop|documents?|pictures?|photos?|screenshots?)\s+(?:folder|directory)$/i.test(lower);

  const cleanCandidate = target
    .replace(/^(?:the\s+|that\s+|this\s+)?(?:folder|directory|dir)\s+/i, "")
    .replace(/\s+(?:folder|directory|dir)$/i, "")
    .trim();

  // Check filesystem candidates for named folders/files
  if (cleanCandidate && !/^(?:whatsapp|chrome|edge|notepad|calc|spotify|paint|camera|settings|cmd|powershell|code|taskmgr|youtube|chatgpt)$/i.test(cleanCandidate.toLowerCase())) {
    const paths = getStandardPaths();
    const searchCandidates = [];

    if (/^[a-zA-Z]:[\\/]/i.test(cleanCandidate)) {
      searchCandidates.push(cleanCandidate);
    } else {
      if (lastReferencedPath) {
        searchCandidates.push(path.join(path.dirname(lastReferencedPath), cleanCandidate));
        if (fs.existsSync(lastReferencedPath) && fs.statSync(lastReferencedPath).isDirectory()) {
          searchCandidates.push(path.join(lastReferencedPath, cleanCandidate));
        }
      }
      searchCandidates.push(resolvePath(cleanCandidate, "downloads"));
      searchCandidates.push(path.join(paths.downloads, cleanCandidate));
      searchCandidates.push(resolvePath(cleanCandidate, "desktop"));
      searchCandidates.push(path.join(paths.desktop, cleanCandidate));
      searchCandidates.push(resolvePath(cleanCandidate, "pictures"));
      searchCandidates.push(path.join(paths.pictures, cleanCandidate));
      searchCandidates.push(resolvePath(cleanCandidate, "documents"));
      searchCandidates.push(path.join(paths.documents, cleanCandidate));
      searchCandidates.push(path.join(paths.workspace, cleanCandidate));
    }

    for (const cand of searchCandidates) {
      if (cand && fs.existsSync(cand)) {
        try {
          const stats = fs.statSync(cand);
          if (stats.isDirectory()) {
            lastOpenedApp = "explorer";
            lastOpenedTarget = cand;
            lastReferencedPath = cand;
            saveOrionSessionState();
            console.log(`📂 [ORION OS] Opened folder in File Explorer: "${cand}"`);
            await launchFolderInExplorer(cand);
            return {
              success: true,
              message: `📂 *[ORION OS]* Opened folder **${path.basename(cand)}** (\`${cand}\`) on your PC! 📁✅`
            };
          } else if (stats.isFile() && (!isExplicitFolderMention || cleanCandidate.includes("."))) {
            lastOpenedApp = path.basename(cand);
            lastOpenedTarget = cand;
            lastReferencedPath = cand;
            saveOrionSessionState();
            console.log(`📄 [ORION OS] Opened file: "${cand}"`);
            exec(`start "" "${cand}"`);
            return {
              success: true,
              message: `📄 *[ORION OS]* Opened file **${path.basename(cand)}** (\`${cand}\`)! 🚀✅`
            };
          }
        } catch (e) {}
      }
    }

    if (isExplicitFolderMention) {
      return {
        success: false,
        message: `⚠️ *[ORION OS]* Folder **${cleanCandidate}** was not found in Downloads, Desktop, Pictures, or Documents on your PC.`
      };
    }
  }

  if (lower.includes("download")) lastOpenedTarget = "downloads";
  else if (lower.includes("desktop")) lastOpenedTarget = "desktop";
  else if (lower.includes("doc")) lastOpenedTarget = "documents";
  else if (lower.includes("screenshot")) lastOpenedTarget = "screenshots";
  else if (lower.includes("temp")) lastOpenedTarget = "temp";

  // 1. YouTube ("you", "youtube", "yt") -> triggers Ctrl + Alt + X + opens YouTube
  if (/^(?:you|youtube|yt)$/i.test(lower) || /^(?:open\s+)?(?:you|youtube|yt)$/i.test(lower)) {
    lastOpenedApp = "youtube";
    await sendHotkey("ctrl+alt+x");
    exec('start "" "https://www.youtube.com"');
    return { success: true, message: `🚀 *[ORION OS]* Opened **YouTube** via \`Ctrl + Alt + X\`! 📺✨` };
  }

  // 2. ChatGPT ("gpt", "chatgpt", "chat gpt") -> searches and opens ChatGPT
  if (/^(?:gpt|chatgpt|chat\s*gpt)$/i.test(lower) || /^(?:open\s+)?(?:gpt|chatgpt|chat\s*gpt)$/i.test(lower)) {
    lastOpenedApp = "chatgpt";
    exec('start "" "https://chatgpt.com"');
    return { success: true, message: `🤖 *[ORION OS]* Opened **ChatGPT** (\`https://chatgpt.com\`)! 🧠✨` };
  }

  // 3. File Explorer ("file", "files", "explorer", "my pc", "this pc") -> triggers Ctrl + Alt + C
  if (/^files?$|^file\s+explorer$|^explorer$|^my pc$|^this pc$|^computer$/i.test(lower)) {
    lastOpenedApp = "explorer";
    await sendHotkey("ctrl+alt+c");
    const paths = getStandardPaths();
    await launchFolderInExplorer(paths.downloads || "C:\\");
    return { success: true, message: `📂 *[ORION OS]* Opened **File Explorer** via \`Ctrl + Alt + C\`! 📁✅` };
  }

  if (/^downloads?$|^download$/i.test(lower) || /downloads?\s+folder|download\s+folder/i.test(lower)) {
    lastOpenedApp = "explorer";
    const paths = getStandardPaths();
    await launchFolderInExplorer(paths.downloads);
    return { success: true, message: `📂 *[ORION OS]* Opened **Downloads** folder on your PC! ✅` };
  }
  if (/^documents?$|^docs?$/i.test(lower) || /documents?\s+folder|docs?\s+folder/i.test(lower)) {
    lastOpenedApp = "explorer";
    const paths = getStandardPaths();
    await launchFolderInExplorer(paths.documents);
    return { success: true, message: `📂 *[ORION OS]* Opened **Documents** folder on your PC! ✅` };
  }
  if (/^desktop$/i.test(lower) || /desktop\s+folder/i.test(lower)) {
    lastOpenedApp = "explorer";
    const paths = getStandardPaths();
    await launchFolderInExplorer(paths.desktop);
    return { success: true, message: `📂 *[ORION OS]* Opened **Desktop** folder on your PC! ✅` };
  }
  if (/^pictures?$|^photos?$/i.test(lower) || /pictures?\s+folder/i.test(lower)) {
    lastOpenedApp = "explorer";
    const paths = getStandardPaths();
    await launchFolderInExplorer(paths.pictures);
    return { success: true, message: `📂 *[ORION OS]* Opened **Pictures** folder on your PC! ✅` };
  }
  if (/^(?:screenshots?|screen\s*shots?)\s+folder$/i.test(lower) || /folder\s+(?:of\s+)?(?:screenshots?|screen\s*shots?)$/i.test(lower)) {
    lastOpenedApp = "explorer";
    const paths = getStandardPaths();
    const scPath = fs.existsSync(paths.screenshots) ? paths.screenshots : paths.pictures;
    await launchFolderInExplorer(scPath);
    return { success: true, message: `📂 *[ORION OS]* Opened **Screenshots** folder on your PC! ✅` };
  }

  // Open screenshot image file if referred to
  if (
    /(?:screen\s*shots?|screenshots?|scrrenshots?|screenshorts?|screenshoots?|screnshots?|snip|snap)/i.test(lower) ||
    /^(?:that|this|the|last|recent|taken)?\s*(?:photo|picture|image|pic)\s*(?:taken|captured)?$/i.test(lower)
  ) {
    return await openLastScreenshot();
  }

  if (/^https?:\/\//i.test(target) || /^www\./i.test(target)) {
    lastOpenedApp = "chrome";
    exec(`start "" "${target}"`);
    return { success: true, message: `🌐 *[ORION OS]* Opened URL: \`${target}\`! ✅` };
  }

  // Direct Execution for Known Desktop Applications (Instant, 100% Reliable)
  if (/camera|webcam/i.test(lower)) {
    lastOpenedApp = "camera";
    try { exec("start microsoft.windows.camera:"); } catch (e) {}
    return { success: true, message: `🚀 *[ORION OS]* Opened **Windows Camera**! 📸✅` };
  } else if (/notepad/i.test(lower)) {
    lastOpenedApp = "notepad";
    exec("start notepad.exe");
    return { success: true, message: `🚀 *[ORION OS]* Opened **Notepad**! ✅` };
  } else if (/chrome|google chrome/i.test(lower)) {
    lastOpenedApp = "chrome";
    exec('start "" "chrome"');
    return { success: true, message: `🚀 *[ORION OS]* Opened **Google Chrome**! ✅` };
  } else if (/edge|msedge/i.test(lower)) {
    lastOpenedApp = "edge";
    exec('start "" "msedge"');
    return { success: true, message: `🚀 *[ORION OS]* Opened **Microsoft Edge**! ✅` };
  } else if (/calc|calculator/i.test(lower)) {
    lastOpenedApp = "calculator";
    exec("start calc.exe");
    return { success: true, message: `🚀 *[ORION OS]* Opened **Calculator**! ✅` };
  } else if (/code|vs\s*code|visual studio code/i.test(lower)) {
    lastOpenedApp = "visual studio code";
    exec("code", (err) => {
      if (err) exec('start "" "%LOCALAPPDATA%\\Programs\\Microsoft VS Code\\Code.exe"');
    });
    return { success: true, message: `🚀 *[ORION OS]* Opened **VS Code**! ✅` };
  } else if (/taskmgr|task manager/i.test(lower)) {
    lastOpenedApp = "task manager";
    exec("start taskmgr.exe");
    return { success: true, message: `🚀 *[ORION OS]* Opened **Task Manager**! ✅` };
  } else if (/cmd|command prompt|terminal/i.test(lower)) {
    lastOpenedApp = "cmd";
    exec("start cmd.exe");
    return { success: true, message: `🚀 *[ORION OS]* Opened **Command Prompt**! ✅` };
  } else if (/powershell/i.test(lower)) {
    lastOpenedApp = "powershell";
    exec("start powershell.exe");
    return { success: true, message: `🚀 *[ORION OS]* Opened **PowerShell**! ✅` };
  } else if (/settings/i.test(lower)) {
    lastOpenedApp = "settings";
    exec("start ms-settings:");
    return { success: true, message: `🚀 *[ORION OS]* Opened **Windows Settings**! ✅` };
  } else if (/whatsapp/i.test(lower)) {
    lastOpenedApp = "whatsapp";
    exec("start whatsapp:");
    return { success: true, message: `🚀 *[ORION OS]* Opened **WhatsApp**! ✅` };
  } else if (/spotify/i.test(lower)) {
    lastOpenedApp = "spotify";
    exec("start spotify:");
    return { success: true, message: `🚀 *[ORION OS]* Opened **Spotify**! ✅` };
  } else if (/paint|mspaint/i.test(lower)) {
    lastOpenedApp = "mspaint";
    exec("start mspaint.exe");
    return { success: true, message: `🚀 *[ORION OS]* Opened **Paint**! ✅` };
  }

  // Fallback to Windows Search for other third-party applications
  let searchAppName = target;
  let displayAppName = target;

  if (/telegram/i.test(lower)) {
    searchAppName = "telegram";
    displayAppName = "Telegram";
  } else if (/discord/i.test(lower)) {
    searchAppName = "discord";
    displayAppName = "Discord";
  } else if (/excel/i.test(lower)) {
    searchAppName = "excel";
    displayAppName = "Microsoft Excel";
  } else if (/word|ms\s*word/i.test(lower)) {
    searchAppName = "word";
    displayAppName = "Microsoft Word";
  } else if (/powerpoint|ppt/i.test(lower)) {
    searchAppName = "powerpoint";
    displayAppName = "PowerPoint";
  } else if (/photos?|gallery/i.test(lower)) {
    searchAppName = "photos";
    displayAppName = "Windows Photos";
  }

  lastOpenedApp = searchAppName || target;
  return await launchAppViaWindowsSearch(searchAppName, `🚀 *[ORION OS]* Opened **${displayAppName}** via Windows Search flow! ✅`);
}

/**
 * Back to Work Executive Routine:
 * Opens WhatsApp, ChatGPT, and File Explorer sequentially on the desktop.
 */
async function handleBackToWorkRoutine() {
  console.log(`💼 [ORION OS] Executing "Back to Work" workspace setup...`);
  const paths = getStandardPaths();

  // 1. Open WhatsApp Desktop App
  try {
    lastOpenedApp = "whatsapp";
    exec("start whatsapp:");
    console.log(`📱 [ORION OS] Launched WhatsApp`);
  } catch (e) {
    console.warn("Could not launch whatsapp:", e.message);
  }

  await new Promise((r) => setTimeout(r, 700));

  // 2. Open ChatGPT in Default Browser
  try {
    lastOpenedApp = "chatgpt";
    exec('start "" "https://chatgpt.com"');
    console.log(`🤖 [ORION OS] Launched ChatGPT`);
  } catch (e) {
    console.warn("Could not launch chatgpt:", e.message);
  }

  await new Promise((r) => setTimeout(r, 700));

  // 3. Open File Explorer to user's folder (Downloads / Files)
  const targetFolder = paths.downloads || "C:\\";
  try {
    lastOpenedApp = "explorer";
    lastOpenedTarget = targetFolder;
    lastReferencedPath = targetFolder;
    saveOrionSessionState();
    await launchFolderInExplorer(targetFolder);
    console.log(`📂 [ORION OS] Launched File Explorer`);
  } catch (e) {
    console.warn("Could not launch file explorer:", e.message);
  }

  return {
    success: true,
    message: `💼 *[ORION OS — BACK TO WORK ACTIVATED]* 🚀⚡\n\n• 📱 **WhatsApp** opened & ready\n• 🤖 **ChatGPT** launched (\`chatgpt.com\`)\n• 📂 **File Explorer** opened (\`${targetFolder}\`)\n\n_Your workspace is ready. Let's get to work!_ 💻🔥`
  };
}

/**
 * "The End" Executive Sign-Off Routine:
 * Closes all open applications and initiates a safe Windows PC shutdown.
 */
async function handleTheEndRoutine() {
  console.log(`🌙 [ORION OS] "The End" routine triggered: Closing all applications and shutting down PC...`);
  const scriptPath = path.join(__dirname, 'closeAllAndShutdown.ps1');

  try {
    exec(`powershell -NoProfile -ExecutionPolicy Bypass -File "${scriptPath}"`, (err, stdout, stderr) => {
      if (err) {
        console.error('[ORION OS] closeAllAndShutdown error:', err.message, stderr);
        try { exec('shutdown /s /t 5 /c "Orion OS: The End"'); } catch (_) {}
      } else {
        console.log('[ORION OS] closeAllAndShutdown completed:', stdout.trim());
      }
    });

    return {
      success: true,
      message: `🌙 *[ORION OS — THE END]* 🛑🔌\n\n• 🚪 **Closing all open applications & windows...**\n• ⚡ **PC shutting down in 5 seconds.**\n\n_Good night! Have a great rest._ ✨👋`
    };
  } catch (err) {
    console.warn('[ORION OS] Fallback shutdown:', err.message);
    exec('shutdown /s /t 5');
    return {
      success: true,
      message: `🔌 *[ORION OS]* Closing apps and shutting down PC in 5 seconds...`
    };
  }
}

/**
 * Send Alt + F4 keypress to active window or specific target app window
 */
async function sendAltF4(appName = null) {
  const clean = (appName || "").trim().replace(/\.exe$/i, "");
  console.log(`🛑 [ORION OS] Sending Alt + F4 / Close to ${clean ? `"${clean}"` : "active front window"}...`);

  const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$def = @"
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public class AltF4Sender {
    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern void SwitchToThisWindow(IntPtr hWnd, bool fUnknown);

    [DllImport("user32.dll")]
    public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, UIntPtr dwExtraInfo);
    [DllImport("user32.dll")]
    public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
    [DllImport("user32.dll")]
    public static extern bool BringWindowToTop(IntPtr hWnd);
    [DllImport("user32.dll")]
    public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);
    [DllImport("user32.dll")]
    public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")]
    public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);
    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
    public static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

    public const byte VK_MENU = 0x12; // Alt key
    public const byte VK_F4 = 0x73;   // F4 key
    public const uint KEYEVENTF_KEYUP = 0x0002;
    public const int SW_RESTORE = 9;
    public const int SW_SHOW = 5;
    public static readonly IntPtr HWND_TOPMOST = new IntPtr(-1);
    public static readonly IntPtr HWND_NOTOPMOST = new IntPtr(-2);
    public const uint SWP_NOSIZE = 0x0001;
    public const uint SWP_NOMOVE = 0x0002;
    public const uint SWP_SHOWWINDOW = 0x0040;
    public const uint WM_CLOSE = 0x0010;
    public const uint WM_SYSCOMMAND = 0x0112;
    public const uint SC_CLOSE = 0xF060;

    public static void SendAltF4Direct() {
        keybd_event(VK_MENU, 0, 0, UIntPtr.Zero);
        keybd_event(VK_F4, 0, 0, UIntPtr.Zero);
        Thread.Sleep(60);
        keybd_event(VK_F4, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
        keybd_event(VK_MENU, 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
    }

    public static void CloseWindow(IntPtr hWnd) {
        if (hWnd != IntPtr.Zero) {
            PostMessage(hWnd, WM_SYSCOMMAND, (IntPtr)SC_CLOSE, IntPtr.Zero);
            PostMessage(hWnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        }
    }
}
"@
if (-not ([System.Management.Automation.PSTypeName]'AltF4Sender').Type) {
    Add-Type -TypeDefinition $def -ReferencedAssemblies System.Windows.Forms
}

$raw = "${clean.replace(/["'`$\\]/g, "")}".ToLower()
$protected = @('node', 'antigravity', 'conhost', 'powershell', 'cmd', 'dwm', 'csrss', 'lsass', 'services', 'svchost', 'smss', 'wininit', 'winlogon', 'taskhostw', 'sihost', 'ctfmon', 'code', 'cursor', 'devenv', 'windowsterminal', 'explorer')
$browserProcs = @('chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi')

if ($raw) {
    $cleanNoSpace = $raw -replace "\s+", ""
    $p = Get-Process -ErrorAction SilentlyContinue | Where-Object { 
        $pName = $_.ProcessName.ToLower()
        if ($protected -contains $pName) { return $false }

        if ($raw -match "whatsapp") {
            return ($pName -in @('whatsapp', 'whatsapp.root', 'whatsappnative'))
        }

        if ($raw -match "note\s*pad") {
            return ($pName -eq 'notepad')
        }

        if ($raw -match "calc|calculator") {
            return ($pName -in @('calculatorapp', 'calculator'))
        }

        if ($pName -eq $raw -or $pName -eq $cleanNoSpace) { return $true }

        # Restricted fallback window title match (excluding browsers & workspace references)
        if ($browserProcs -notcontains $pName) {
            $wTitle = if ($_.MainWindowTitle) { $_.MainWindowTitle.ToLower() } else { "" }
            if ($wTitle -and ($wTitle -notlike "*whatsapp chatbot*") -and $raw.Length -ge 4) {
                return ($wTitle -like "* - $raw*" -or $wTitle -like "$raw*" -or $wTitle -eq $raw)
            }
        }
        return $false
    } | Where-Object { $_.MainWindowHandle -ne [IntPtr]::Zero } | Select-Object -First 1

    if ($p) {
        [AltF4Sender]::CloseWindow($p.MainWindowHandle)
        $procName = $p.ProcessName
        $procTitle = $p.MainWindowTitle
        Write-Output "ALT_F4_SENT---$procName---$procTitle"
    } else {
        Write-Output "NOT_FOUND"
    }
} else {
    $fg = [AltF4Sender]::GetForegroundWindow()
    if ($fg -ne [IntPtr]::Zero) {
        $procId = 0
        [AltF4Sender]::GetWindowThreadProcessId($fg, [ref]$procId) | Out-Null
        
        $sbTitle = New-Object System.Text.StringBuilder 256
        [AltF4Sender]::GetWindowText($fg, $sbTitle, 256) | Out-Null
        $winTitle = $sbTitle.ToString()

        $sbClass = New-Object System.Text.StringBuilder 256
        [AltF4Sender]::GetClassName($fg, $sbClass, 256) | Out-Null
        $className = $sbClass.ToString()

        if ($className -in @('Progman', 'WorkerW', 'Shell_TrayWnd')) {
            Write-Output "DESKTOP_FOCUSED"
        } else {
            $proc = Get-Process -Id $procId -ErrorAction SilentlyContinue
            $procName = if ($proc) { $proc.ProcessName.ToLower() } else { "" }

            if ($proc -and ($protected -contains $procName)) {
                Write-Output "PROTECTED_SKIPPED---$procName"
            } else {
                [AltF4Sender]::CloseWindow($fg)
                $finalName = if ($proc) { $proc.ProcessName } else { "Active App" }
                Write-Output "ALT_F4_SENT---$finalName---$winTitle"
            }
        }
    } else {
        Write-Output "NO_WINDOW"
    }
}
`;

  try {
    const res = await runPowerShell(psScript);
    const output = (res.output || "").trim();
    if (output.includes("PROTECTED_SKIPPED")) {
      return {
        success: false,
        message: `🛡️ *[ORION OS]* The active foreground window is protected (IDE/Terminal/System) and was not closed for your safety.`
      };
    }
    if (output.includes("DESKTOP_FOCUSED") || output.includes("NO_WINDOW")) {
      return {
        success: true,
        message: `🖥️ *[ORION OS]* The Desktop is currently in front. No active application window is open.`
      };
    }
    if (output.includes("NOT_FOUND")) {
      return {
        success: false,
        message: `ℹ️ *[ORION OS]* Could not find any running window matching **${clean}**.`
      };
    }

    let closedName = clean || "Active Application";
    let windowTitle = "";
    if (output.includes("---")) {
      const parts = output.split("---");
      if (parts[1]) closedName = parts[1].trim();
      if (parts[2]) windowTitle = parts[2].trim();
    }

    const displayName = windowTitle && windowTitle !== closedName ? `${closedName} — "${windowTitle}"` : closedName;

    return {
      success: true,
      message: `🛑 *[ORION OS]* Closed **${displayName}** currently in the front! ⌨️✅`
    };
  } catch (err) {
    return { success: false, message: `⚠️ Could not close window: ${err.message}` };
  }
}

async function closeApp(appName, history = []) {
  let clean = (appName || "").trim().replace(/\.exe$/i, "");
  if (/^note\s*pad$/i.test(clean)) clean = "notepad";
  else if (/^vs\s*code$/i.test(clean)) clean = "code";
  else if (/^calc|calculator$/i.test(clean)) clean = "calculator";

  // 1. Check if user explicitly wants to close the front/current/active app window
  const isFrontAppExplicit =
    !clean ||
    /^(?:current\s+app|the\s+current\s+app|current\s+window|the\s+current\s+window|active\s+app|active\s+window|front\s+app|front\s+window|foreground\s+app|foreground\s+window|the\s+app\s+in\s+front|app\s+in\s+front|the\s+window\s+in\s+front|window\s+in\s+front|opened\s+app\s+in\s+front|opend\s+app\s+in\s+front|opened\s+app\s+in\s+the\s+front|opend\s+app\s+in\s+the\s+front|currently\s+open(?:ed|d)?\s+app.*|currently\s+open(?:ed|d)?\s+window.*|open(?:ed|d)?\s+app\s+in\s+(?:the\s+)?front|open(?:ed|d)?\s+window\s+in\s+(?:the\s+)?front|top\s+app|top\s+window|active\s+window|active\s+app|window|app|application|program)$/i.test(clean);

  if (isFrontAppExplicit) {
    return await sendAltF4();
  }

  // 2. Resolve pronouns and generic references like "it", "that", "this" based on session memory
  if (/^(?:it|that|this|them|it\s+now|that\s+now)$/i.test(clean)) {
    if (lastOpenedApp) {
      clean = lastOpenedApp;
    } else if (history && history.length > 0) {
      for (let i = history.length - 1; i >= 0; i--) {
        const text = history[i].text || "";
        const m = text.match(/(?:open|opened|launch|launched|start|started)\s+([a-zA-Z0-9_ -]+)/i);
        if (m) {
          const cand = m[1].trim();
          if (!/^(?:files?|folder|downloads?|desktop|documents?|pictures?|temp|screenshot|status|pc|app|apps|window)$/i.test(cand)) {
            clean = cand;
            lastOpenedApp = cand;
            break;
          }
        }
      }
    }
  }

  if (!clean || /^(?:it|that|this|them)$/i.test(clean)) {
    return await sendAltF4();
  }

  // Prevent dangerous mass-close targets
  if (/^(?:all|all\s+(?:the\s+)?apps?|everything|all\s+(?:the\s+)?windows?|all\s+(?:the\s+)?programs?|processes?|system)$/i.test(clean)) {
    return {
      success: false,
      message: `⚠️ *[ORION OS]* For system safety, closing "all apps" simultaneously is disabled. Please specify a specific application name (e.g. *#close chrome*, *#close notepad*).`
    };
  }

  console.log(`🛑 [ORION OS] Targeting process for "${clean}" and closing safely...`);

  const psScript = `
Add-Type -AssemblyName System.Windows.Forms
$def = @"
using System;
using System.Runtime.InteropServices;
using System.Threading;

public class AltF4AppCloser {
    [DllImport("user32.dll")]
    public static extern bool PostMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

    public const uint WM_CLOSE = 0x0010;
    public const uint WM_SYSCOMMAND = 0x0112;
    public const uint SC_CLOSE = 0xF060;

    public static void CloseWindow(IntPtr hWnd) {
        if (hWnd != IntPtr.Zero) {
            PostMessage(hWnd, WM_SYSCOMMAND, (IntPtr)SC_CLOSE, IntPtr.Zero);
            PostMessage(hWnd, WM_CLOSE, IntPtr.Zero, IntPtr.Zero);
        }
    }
}
"@
if (-not ([System.Management.Automation.PSTypeName]'AltF4AppCloser').Type) {
    Add-Type -TypeDefinition $def -ReferencedAssemblies System.Windows.Forms
}

    $raw = "${clean.replace(/["'`$\\]/g, "")}".ToLower()
    $protected = @('node', 'antigravity', 'conhost', 'powershell', 'cmd', 'dwm', 'csrss', 'lsass', 'services', 'svchost', 'smss', 'wininit', 'winlogon', 'taskhostw', 'sihost', 'ctfmon', 'code', 'cursor', 'devenv', 'windowsterminal', 'explorer')
    $browserProcs = @('chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi')
    $names = @()

    $isExplicitWhatsApp = $false
    if ($raw -match "whatsapp") {
      $isExplicitWhatsApp = $true
      $names = @("WhatsApp", "WhatsApp.Root", "WhatsAppNative")
    } elseif ($raw -match "camera|webcam") {
      $names = @("WindowsCamera", "Camera")
    } elseif ($raw -match "chrome") {
      $names = @("chrome")
    } elseif ($raw -match "code|vs\\s*code|visual studio") {
      $names = @("Code")
    } elseif ($raw -match "notepad") {
      $names = @("notepad")
    } elseif ($raw -match "calc|calculator") {
      $names = @("CalculatorApp", "Calculator")
    } elseif ($raw -match "word|ms\\s*word") {
      $names = @("WINWORD")
    } elseif ($raw -match "excel") {
      $names = @("EXCEL")
    } elseif ($raw -match "powerpoint|ppt") {
      $names = @("POWERPNT")
    } elseif ($raw -match "photos?|gallery") {
      $names = @("Microsoft.Photos", "PhotosApp", "Photos")
    } elseif ($raw -match "paint|mspaint") {
      $names = @("mspaint", "PaintApp")
    } elseif ($raw -match "spotify") {
      $names = @("Spotify")
    } elseif ($raw -match "telegram") {
      $names = @("Telegram")
    } elseif ($raw -match "discord") {
      $names = @("Discord")
    } elseif ($raw -match "taskmgr|task manager") {
      $names = @("Taskmgr")
    } elseif ($raw -match "edge|msedge") {
      $names = @("msedge")
    } else {
      $names = @($raw)
    }

    # Step 1: Find matching processes strictly by process name or very safe fallback
    $foundWindow = $false
    $matchingProcs = Get-Process -ErrorAction SilentlyContinue | Where-Object {
        $pName = $_.ProcessName.ToLower()
        if ($protected -contains $pName) { return $false }

        # 1. Exact process name match
        foreach ($n in $names) {
            if ($pName -eq $n.ToLower()) {
                return $true
            }
        }

        # 2. Never match browsers or IDEs via loose window title fallback
        if (-not $isExplicitWhatsApp -and ($browserProcs -notcontains $pName)) {
            $wTitle = if ($_.MainWindowTitle) { $_.MainWindowTitle.ToLower() } else { "" }
            if ($wTitle -and ($wTitle -notlike "*whatsapp chatbot*") -and $raw.Length -ge 4) {
                if ($wTitle -like "* - $raw*" -or $wTitle -like "$raw*" -or $wTitle -eq $raw) {
                    return $true
                }
            }
        }
        return $false
    }

    foreach ($p in $matchingProcs) {
        if ($p.MainWindowHandle -ne [IntPtr]::Zero) {
            [AltF4AppCloser]::CloseWindow($p.MainWindowHandle)
            $foundWindow = $true
        }
    }

    Start-Sleep -Milliseconds 400

    # Step 2: If graceful close did not terminate the target process, stop only the exact matching processes
    $killed = $false
    foreach ($p in $matchingProcs) {
        $check = Get-Process -Id $p.Id -ErrorAction SilentlyContinue
        if ($check) {
            $check | Stop-Process -Force -ErrorAction SilentlyContinue
            $killed = $true
        }
    }

    if ($foundWindow -or $killed) {
        Write-Output "CLOSED"
    } else {
        Write-Output "NOT_FOUND"
    }
  `;

  try {
    const res = await runPowerShell(psScript);
    const output = (res.output || "").trim();
    if (lastOpenedApp && lastOpenedApp.toLowerCase() === clean.toLowerCase()) {
      lastOpenedApp = null;
    }
    if (output.includes("NOT_FOUND")) {
      if (/whatsapp/i.test(clean)) {
        return {
          success: false,
          message: `ℹ️ *[ORION OS]* WhatsApp Desktop application is not running. (Note: If you are using WhatsApp Web in your browser, Orion OS will not close the browser to avoid closing your other tabs.)`
        };
      }
      return { success: false, message: `ℹ️ *[ORION OS]* Could not find any running window or process matching **${clean}**.` };
    }
    return { success: true, message: `🛑 *[ORION OS]* Closed **${clean}**! ⌨️✅` };
  } catch (err) {
    return { success: false, message: `⚠️ *[ORION OS]* Could not close ${clean}: ${err.message}` };
  }
}

async function handleVolumeControl(action) {
  try {
    let key = "";
    let desc = "";
    if (/mute|unmute/i.test(action)) { key = "0xAD"; desc = "Mute / Unmute toggled"; }
    else if (/up|increase/i.test(action)) { key = "0xAF"; desc = "Volume Increased (+)"; }
    else if (/down|decrease/i.test(action)) { key = "0xAE"; desc = "Volume Decreased (-)"; }

    if (key) {
      const psScript = `$obj = New-Object -ComObject Wscript.Shell; $obj.SendKeys([char]${key})`;
      await runPowerShell(psScript);
      return { success: true, message: `🔊 *[ORION OS — AUDIO CONTROL]*\n\n• *Action:* ${desc} ✅` };
    }
  } catch (e) {}
  return null;
}

async function handlePowerManagement(action) {
  const lower = action.toLowerCase();
  if (/sleep|hibernate/i.test(lower)) {
    exec("rundll32.exe powrprof.dll,SetSuspendState 0,1,0");
    return { success: true, message: `🌙 *[ORION OS]* PC entering Sleep mode. Goodnight! 💤` };
  }
  if (/restart|reboot/i.test(lower)) {
    exec("shutdown /r /t 10 /c \"Orion OS WhatsApp Remote Restart\"");
    return { success: true, message: `🔄 *[ORION OS]* PC will restart in 10 seconds. (Send \`#cmd shutdown /a\` to cancel)` };
  }
  if (/the\s+end/i.test(lower)) {
    return await handleTheEndRoutine();
  }
  if (/shutdown|turn off/i.test(lower)) {
    exec("shutdown /s /t 15 /c \"Orion OS WhatsApp Remote Shutdown\"");
    return { success: true, message: `🔌 *[ORION OS]* PC will shut down in 15 seconds. (Send \`#cmd shutdown /a\` to cancel)` };
  }
  if (/cancel shutdown|cancel restart|abort shutdown/i.test(lower)) {
    exec("shutdown /a");
    return { success: true, message: `🛑 *[ORION OS]* Scheduled shutdown cancelled! ✅` };
  }
  return null;
}

// ------------------------------------------------------------
//  AI DYNAMIC ACTION RESOLVER
// ------------------------------------------------------------
async function resolveDynamicAIOrionAction(userMessage, history = []) {
  const prompt = `You are Orion OS — the unconstrained Executive Desktop Automation & System Engine for Shubham Vernekar.
Shubham is messaging you from his WhatsApp to control, manipulate files, create/delete/rename folders, and execute actions on his Windows PC (${os.hostname()}).
You have FULL, UNCONSTRAINED ADMINISTRATOR AUTHORITY to perform ANY file, folder, app, terminal, or system operation requested.

User Command: "${userMessage}"

Classify into one of these actions:
1. STRUCTURE_RENAME_FOLDER: Rename all files in a folder into a clean, structured format (folder, style: 'clean' | 'numbered' | 'dated')
2. DELETE_SCREENSHOTS: Delete all screenshot / screen capture files across standard screenshot directories or in a specific folder (folder)
3. DELETE_PATTERN: Delete files of a specific type or extension like pdfs, images, zip, docx, videos (query, folder)
4. DELETE_SPECIFIC_FILE: Delete a specific named file (fileName, folder)
5. CREATE_FILE: Create a file with content (targetPath, content)
6. CREATE_FOLDER: Create a directory / folder (targetPath)
7. DELETE_ITEM: Delete a file or folder (targetPath)
8. RENAME_ITEM: Rename / move a file or folder (oldPath, newPath)
9. READ_FILE: View content of a text/code file (targetPath)
10. LIST_DIR: List files in a directory (targetPath)
11. SEARCH_FILES: Search for files by name/keyword (query)
12. OPEN_ITEM: Open an app, folder, file or URL (target)
13. CLOSE_ITEM: Close or terminate an application or process (target)
14. CLEAR_FOLDER: Empty/clear all files inside a folder (targetFolder)
15. SHELL_SCRIPT: Run a custom PowerShell script on his Windows PC (powershellCommand)
16. NOT_DESKTOP: General conversation unrelated to controlling his PC

Respond ONLY with valid JSON:
{
  "isDesktopAction": boolean,
  "action": "STRUCTURE_RENAME_FOLDER | DELETE_SCREENSHOTS | DELETE_PATTERN | DELETE_SPECIFIC_FILE | CREATE_FILE | CREATE_FOLDER | DELETE_ITEM | RENAME_ITEM | READ_FILE | LIST_DIR | SEARCH_FILES | OPEN_ITEM | CLOSE_ITEM | CLEAR_FOLDER | SHELL_SCRIPT | NOT_DESKTOP",
  "targetPath": "filename or relative/absolute path or app name",
  "folder": "folder name like downloads, desktop, documents, pictures, screenshots",
  "oldPath": "old name/path for rename",
  "newPath": "new name/path for rename",
  "content": "text content to write inside file",
  "query": "search query or file type (e.g. screenshots, pdf, png)",
  "style": "clean | numbered | dated",
  "powershellCommand": "valid PowerShell command",
  "confirmationText": "Clear explanation of the action performed"
}`;

  try {
    const data = await executeGeminiRequest({
      contents: [{ role: "user", parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: 600,
        responseMimeType: "application/json",
      },
    });

    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
    const parsed = cleanAndParseJson(raw);

    if (parsed && parsed.isDesktopAction) {
      switch (parsed.action) {
        case "STRUCTURE_RENAME_FOLDER":
          return await structureAndRenameFolder(parsed.folder || parsed.targetPath || "downloads", parsed.style || "clean");
        case "DELETE_SCREENSHOTS":
          return await deleteScreenshots(parsed.folder || parsed.targetPath || null);
        case "DELETE_PATTERN":
          return await deleteFilesByPattern(parsed.query || parsed.targetPath || "files", parsed.folder || "downloads");
        case "DELETE_SPECIFIC_FILE":
          return await deleteSpecificFile(parsed.targetPath, parsed.folder);
        case "CREATE_FILE":
          return await createFile(parsed.targetPath, parsed.content || "");
        case "CREATE_FOLDER":
          return await createFolder(parsed.targetPath);
        case "DELETE_ITEM":
          return await deleteItem(parsed.targetPath);
        case "RENAME_ITEM":
          return await renameItem(parsed.oldPath || parsed.targetPath, parsed.newPath);
        case "READ_FILE":
          return await readFileContent(parsed.targetPath);
        case "LIST_DIR":
          return await listDirectory(parsed.targetPath);
        case "SEARCH_FILES":
          return await searchFiles(parsed.query || parsed.targetPath);
        case "OPEN_ITEM":
          return await openItem(parsed.targetPath);
        case "CLOSE_ITEM":
          return await closeApp(parsed.targetPath || lastOpenedApp, history);
        case "CLEAR_FOLDER":
          return await clearFolderFiles(parsed.targetPath || "downloads");
        case "SHELL_SCRIPT":
          if (parsed.powershellCommand) {
            const res = await runPowerShell(parsed.powershellCommand);
            return {
              success: true,
              message: `⚡ *[ORION OS — SCRIPT EXECUTED]*\n\n\`\`\`powershell\n${parsed.powershellCommand}\n\`\`\`\n\n📋 *Output:*\n\`\`\`\n${res.output ? res.output.substring(0, 1200) : 'Done.'}\n\`\`\``
            };
          }
      }
    }
  } catch (err) {
    console.warn("Orion OS dynamic action note:", err.message);
  }
  return null;
}

// ------------------------------------------------------------
//  COMMAND NORMALIZER (WAKE WORDS, PUNCTUATION, QUOTES & FILLERS)
// ------------------------------------------------------------
function stripOuterQuotes(str) {
  if (!str) return "";
  let s = String(str).trim();
  while (/^["'“”«»\\]|["'“”«»\\]$/.test(s)) {
    const next = s.replace(/^["'“”«»\\]+/, "").replace(/["'“”«»\\]+$/, "").trim();
    if (next === s) break;
    s = next;
  }
  return s;
}

function normalizeOrionCommand(text) {
  if (!text) return "";
  let clean = stripOuterQuotes(text.trim());

  // 1. Strip wake word prefixes: "orion", "hey orion", "ok orion", "hi orion", "hello orion", "orion ai"
  clean = clean.replace(/^(?:hey\s+|ok\s+|okay\s+|hi\s+|hello\s+)?orion(?:\s+ai)?[:,\s\.\-—]+/i, "");
  clean = clean.replace(/^orion\s+/i, "");

  // 2. Strip conversational / polite prefixes:
  // "can you please", "could you please", "can you", "could you", "please", "just", "kindly", "go and", "go ahead and", "help me"
  clean = clean.replace(/^(?:can\s+you\s+(?:please\s+)?|could\s+you\s+(?:please\s+)?|would\s+you\s+(?:please\s+)?|will\s+you\s+(?:please\s+)?|please\s+|just\s+|kindly\s+|go\s+and\s+|go\s+ahead\s+and\s+|help\s+me\s+(?:to\s+)?)/i, "");

  // 3. Strip trailing punctuation: periods, exclamation marks, question marks, commas, colons
  clean = clean.replace(/[\.\?!,;:]+$/g, "").trim();

  // 4. Strip polite / filler suffixes: "please", "now", "quickly", "yaar", "bhai"
  clean = clean.replace(/\s+(?:please|now|quickly|yaar|bhai)$/i, "").trim();

  // 5. Strip any outer quotes once more in case stripped prefixes left quotes around inner command
  clean = stripOuterQuotes(clean);

  return clean;
}

// ------------------------------------------------------------
//  MAIN ORION OS DISPATCH ROUTER
// ------------------------------------------------------------
async function handleOrionOSCommand(userMessage, history = []) {
  if (!userMessage) return null;
  const rawClean = stripOuterQuotes(userMessage.trim());
  const rawPunctFree = rawClean.replace(/[\.\?!,;:]+$/g, "").trim();

  // Direct sleep / wake check
  const isSleepMatch = /^(?:go\s+to\s+sleep|sleep(?:\s+now)?|go\s+to\s+sleep\s*,\s*sleep|orion\s+(?:go\s+to\s+)?sleep|shut\s+eyes|standby|#sleep)$/i.test(rawPunctFree);
  const isWakeMatch = /^(?:orion|hey\s+orion|ok\s+orion|okay\s+orion|hello\s+orion|hi\s+orion|wake\s+up(?:\s+orion)?|orion\s+wake(?:\s+up)?|active|wake|#wake)$/i.test(rawPunctFree);

  if (isSleepMatch) {
    setOrionSleep(true);
    return {
      success: true,
      isSleepEvent: true,
      message: `😴 *[ORION OS — ENTERED SLEEP MODE]* 🌙💤\n\nOrion OS is now in standby sleep mode. I will ignore all PC automation and executive commands until you wake me up.\n\n👉 *To wake me up, just say:* \`Orion\` or \`wake up\`!`,
    };
  }

  if (isWakeMatch) {
    const wasAsleep = isOrionSleeping();
    setOrionSleep(false);
    return {
      success: true,
      isWakeEvent: true,
      message: wasAsleep
        ? `⚡ *[ORION OS — AWAKE & READY]* 🌟🤖\n\nI am awake, online, and listening for your commands!\n• Remote PC control, smart dispatch & scheduler active. ✅`
        : `⚡ *[ORION OS — ONLINE & LISTENING]* 🌟🤖\n\nI am already awake and listening, Shubham! What would you like me to do? 🚀`,
    };
  }

  if (isOrionSleeping()) {
    return {
      success: false,
      isSleeping: true,
      message: `😴 *[ORION OS IS ASLEEP]* 🌙💤\n\nI am currently in sleep mode and not taking commands.\n👉 Send \`Orion\` or \`wake up\` to activate me!`,
    };
  }

  const clean = normalizeOrionCommand(rawClean);
  if (!clean) return null;
  const lower = clean.toLowerCase();

  // SAFETY CHECK: Reject conversational unsend / delete message / cancel commands from entering Orion OS desktop processing!
  if (
    /^(?:delete|unsend|recall|cancel|remove)\s+(?:it|that|this|the\s+message|the\s+sent|sent|last|the\s+last|msg|message|pdf|invoice|document)$/i.test(lower) ||
    /^(?:delete|unsend|recall|cancel|revoke)\s*(?:it|that|this)?$/i.test(lower) ||
    /(?:delete|unsend|recall)\s+(?:that|the)?\s*message\s+sent\b/i.test(lower)
  ) {
    return null;
  }

  // 0B. WRITE ESSAY / REPORT / ARTICLE IN NOTEPAD ("write an essay on global warming", "write an report of 20 lines on Ai", etc.)
  const writeDocMatch =
    // Pattern A: "write an report of 20 lines on AI", "write essay of 500 words on global warming", "write report on AI in 20 lines"
    clean.match(/^(?:please\s+)?(?:write|draft|compose|generate|create|type)\s+(?:a\s+|an\s+)?(?:short|long|brief|detailed|comprehensive|simple)?\s*(essay|report|article|notes?|summary|assignment|speech|paragraph|paper|blog\s+post|doc|document)\s*(?:(?:of|in|with)\s+(\d+\s*(?:lines?|words?|pages?|paragraphs?|points?))\s+)?(?:on|about|for|regarding|titled|of)\s+(.+)$/i) ||
    // Pattern B: "write 20 lines on AI", "write 10 points on global warming"
    clean.match(/^(?:please\s+)?(?:write|draft|compose|generate|create|type)\s+(?:a\s+|an\s+)?(\d+\s*(?:lines?|words?|points?|paragraphs?))\s+(?:essay|report|article|notes?|summary)?\s*(?:on|about|for|regarding|titled|of)\s+(.+)$/i) ||
    // Pattern C: "open notepad and write [docType] on [topic]"
    clean.match(/^(?:please\s+)?(?:open\s+notepad\s+(?:and|then)\s+(?:start\s+)?(?:writing|write)\s+(?:a\s+|an\s+)?)(essay|report|article|notes?|summary|document)\s*(?:(?:of|in|with)\s+(\d+\s*(?:lines?|words?|pages?|paragraphs?|points?))\s+)?(?:on|about|for)\s+(.+)$/i) ||
    // Pattern D: "write in notepad an essay on AI"
    clean.match(/^(?:please\s+)?(?:write|draft|compose|generate|create|type)\s+(?:in\s+notepad\s+|on\s+notepad\s+)(?:a\s+|an\s+)?(essay|report|article|notes?|summary|document)\s*(?:(?:of|in|with)\s+(\d+\s*(?:lines?|words?|pages?|paragraphs?|points?))\s+)?(?:on|about|for)\s+(.+)$/i) ||
    // Pattern E: "open notepad then start writing the content on [topic]"
    clean.match(/^(?:please\s+)?(?:open\s+notepad\s+(?:and|then)\s+(?:start\s+)?(?:writing|write)\s+(?:the\s+)?content\s+(?:on|about|for)\s+)(.+?)(?:\s+(?:and|then)\s+save\s+it(?:\s+with\s+title(?:\s+name)?)?)?$/i) ||
    // Pattern F: "write an essay or a report on [topic]"
    clean.match(/^(?:please\s+)?(?:write|generate|compose|draft)\s+(?:an?\s+)?(essay|report|article|notes?|document)\s+or\s+(?:an?\s+)?(essay|report|article|notes?|document)\s*(?:(?:of|in|with)\s+(\d+\s*(?:lines?|words?|pages?|paragraphs?|points?))\s+)?(?:on|about|for)\s+(.+)$/i) ||
    // Pattern G: "essay on AI", "report on robotics", "report of 20 lines on AI"
    clean.match(/^(essay|report|article|notes?|speech)\s*(?:(?:of|in|with)\s+(\d+\s*(?:lines?|words?|pages?|paragraphs?|points?))\s+)?(?:on|about|for)\s+(.+)$/i);

  const hindiDocMatch =
    clean.match(/(.+?)\s+(?:pe|par|vishay\s+var|baddal)\s+(?:ek\s+)?(?:(\d+\s*(?:lines?|words?|points?))\s+)?(essay|report|nibandh|lekh|notes?)\s+(?:likho|likh|banavo|banao)/i) ||
    clean.match(/(?:notepad\s+(?:kholo|open\s*karo)\s+aur\s+)?(.+?)\s+(?:pe|par)\s+(?:(\d+\s*(?:lines?|words?|points?))\s+)?(essay|report|nibandh|notes?)\s+(?:likho|likh)/i);

  if (writeDocMatch || hindiDocMatch) {
    let docType = "essay";
    let topic = "";
    let lengthConstraint = null;

    if (writeDocMatch) {
      if (/^\d+\s*(?:lines?|words?|points?|paragraphs?)$/i.test(writeDocMatch[1])) {
        lengthConstraint = writeDocMatch[1];
        docType = "report";
        topic = writeDocMatch[2];
      } else if (writeDocMatch[3]) {
        docType = writeDocMatch[1];
        lengthConstraint = writeDocMatch[2] || null;
        topic = writeDocMatch[3];
      } else if (writeDocMatch[2]) {
        docType = writeDocMatch[1];
        topic = writeDocMatch[2];
      } else {
        topic = writeDocMatch[1];
      }
    } else if (hindiDocMatch) {
      topic = hindiDocMatch[1];
      lengthConstraint = hindiDocMatch[2] || null;
      docType = hindiDocMatch[3] || "essay";
      if (/nibandh/i.test(docType)) docType = "essay";
      if (/lekh/i.test(docType)) docType = "article";
    }

    if (/report/i.test(docType)) docType = "report";
    else if (/article/i.test(docType)) docType = "article";
    else if (/notes?/i.test(docType)) docType = "notes";
    else if (/speech/i.test(docType)) docType = "speech";
    else docType = "essay";

    let sendRecipientTarget = null;

    // 1. Extract recipient delivery directives from topic (e.g., "and send to mummy", "and send it to mummy", "and send that to mummy", "aur mummy ko bhejo", "ani mummy la pathav")
    for (let i = 0; i < 2; i++) {
      if (!sendRecipientTarget) {
        const deliverySuffixMatch =
          topic.match(/\s+(?:and\s+|then\s+|aur\s+|ani\s+)?(?:send|deliver|forward|share|dispatch|pathav|pathva|bhejo|whatsapp)(?:\s+(?:it|that|this|the\s+file|the\s+doc|the\s+document|the\s+report|the\s+essay|the\s+notes?))?(?:\s+(?:to|ko|la|with))?\s+([a-zA-Z0-9_\s+@.-]+?)(?:\s+(?:on|via)\s+whatsapp)?$/i) ||
          topic.match(/\s+(?:and\s+|aur\s+|ani\s+)?([a-zA-Z0-9_\s+@.-]+?)\s+(?:ko|la)\s+(?:send\s+karo|bhejo|pathav|pathva|forward\s+karo)$/i);

        if (deliverySuffixMatch) {
          sendRecipientTarget = deliverySuffixMatch[1].trim();
          topic = topic.replace(deliverySuffixMatch[0], "").trim();
        }
      }

      // Clean topic from trailing intent words
      topic = (topic || "")
        .replace(/\s+(?:then\s+)?(?:he\s+should\s+)?(?:open\s+notepad\s+)?(?:then\s+)?(?:start\s+writing\s+)?(?:the\s+content\s+)?(?:and\s+save\s+it(?:\s+with\s+title(?:\s+name)?)?)?$/i, "")
        .replace(/\s+(?:and|then)\s+save(?:\s+it)?(?:\s+with\s+title(?:\s+name)?)?$/i, "")
        .replace(/[\[\]]/g, "")
        .trim();
    }

    // Check for trailing length qualifiers in topic (e.g. "AI in 20 lines")
    const trailingLength = topic.match(/\s+(?:in|of|with)\s+(\d+\s*(?:lines?|words?|points?|paragraphs?))$/i);
    if (trailingLength) {
      if (!lengthConstraint) lengthConstraint = trailingLength[1];
      topic = topic.replace(trailingLength[0], "").trim();
    }

    if (sendRecipientTarget) {
      sendRecipientTarget = sendRecipientTarget
        .replace(/\s+(?:on|via)\s+whatsapp$/i, "")
        .replace(/[?.!,;:]+$/, "")
        .trim();
    }

    if (topic && !/^(?:it|this|that|something|anything|file|folder)$/i.test(topic)) {
      console.log(`📝 [ORION OS] Essay / Report write command matched: "${docType}" on "${topic}"${lengthConstraint ? ` (${lengthConstraint})` : ""}${sendRecipientTarget ? ` -> send to: "${sendRecipientTarget}"` : ""}`);
      return await writeDocumentInNotepad(topic, docType, lengthConstraint, sendRecipientTarget);
    }
  }

  // 0C. FOLLOW-UP DISPATCH OF LAST CREATED / REFERENCED DOCUMENT
  // Strictly requires explicit mention of report, essay, file, doc, document, or notes
  const followUpDocSendMatch =
    clean.match(/^(?:i\s+(?:have|has|had)?\s*(?:already\s+)?told\s+(?:you\s+)?(?:to\s+)?(?:write\s+and\s+)?(?:send|deliver)\s+(?:the\s+report|the\s+essay|the\s+file|the\s+doc|the\s+document)\s*(?:to\s+)?([a-zA-Z0-9_\s+@.-]+)|(?:send|forward|deliver|share)\s+(?:that|the|this|last)\s+(?:report|essay|file|doc|document|notes?)\s+(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+))$/i);

  if (followUpDocSendMatch) {
    const rawRecipient = (followUpDocSendMatch[1] || followUpDocSendMatch[2] || "").trim().replace(/[?.!,;:]+$/, "");
    if (rawRecipient && !/^(?:me|self|myself)$/i.test(rawRecipient)) {
      // Find the last referenced or created document
      let docPath = lastReferencedPath;
      if (!docPath || !fs.existsSync(docPath)) {
        const state = loadOrionSessionState();
        if (state && state.lastReferencedPath && fs.existsSync(state.lastReferencedPath)) {
          docPath = state.lastReferencedPath;
        }
      }

      // Also look on Desktop for any recent Report or Essay txt file
      if (!docPath || !fs.existsSync(docPath)) {
        const paths = getStandardPaths();
        const desktopDir = paths.desktop || path.join(process.env.USERPROFILE || "C:\\Users\\SHUBHAM", "Desktop");
        if (fs.existsSync(desktopDir)) {
          const files = fs.readdirSync(desktopDir)
            .filter(f => /^(?:Report|Essay|Article|Notes?)\s*-\s*.*\.txt$/i.test(f))
            .map(f => path.join(desktopDir, f))
            .sort((a, b) => fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs);
          if (files.length > 0) docPath = files[0];
        }
      }

      if (docPath && fs.existsSync(docPath)) {
        // If file was the un-stripped "Report - AI And Send To Mummy.txt", re-generate cleanly as AI report
        if (/ai\s+and\s+send\s+to\s+mummy/i.test(path.basename(docPath))) {
          console.log(`📝 [ORION OS] Correcting previous un-stripped AI document and dispatching to ${rawRecipient}...`);
          return await writeDocumentInNotepad("Ai", "report", "20 lines", rawRecipient);
        }

        const fileName = path.basename(docPath);
        const content = fs.readFileSync(docPath, "utf-8");
        return {
          success: true,
          message: `📝 *[ORION OS — DOCUMENT READY FOR DISPATCH]* ✨💻\n\n• *File:* \`${fileName}\`\n• *Recipient:* ${rawRecipient}\n• *Status:* Located document and dispatching to WhatsApp! 🚀`,
          documentContent: content,
          targetFilePath: docPath,
          fileName: fileName,
          sendRecipientTarget: rawRecipient,
          formattedTopicTitle: fileName.replace(/\.txt$/i, "").replace(/^(?:Report|Essay|Article|Notes?)\s*-\s*/i, ""),
          docTypeTitle: "Document",
        };
      }
    }
  }

  // 0E. ZIP / COMPRESS FOLDER ON PC & DISPATCH DIRECTLY TO RECIPIENT
  // ("there is a folder [name] so zip it and send to mummy", "zip the folder [name] and send to mummy", etc.)
  let zipFolderQuery = null;
  let zipRecipientTarget = null;

  // Pattern A: "there is a folder [name] so/then/and? zip (it|that)? (select that)? (and|then)? send (that|it)? to [recipient]"
  const zipPatternA = clean.match(/^there\s+is\s+(?:a|an)\s+folder\s+(?:named\s+|called\s+|titled\s+)?["']?([^"'\n]+?)["']?\s+(?:so|then|and)?\s*(?:please\s+)?(?:zip|compress)\s+(?:it|that|this|the\s+folder)?(?:\s*(?:,|and|then)?\s*(?:select|pick|choose)\s*(?:that|it|this)?)*\s*(?:and|then)?\s*(?:send|deliver|forward|share|dispatch)\s+(?:that|it|this)?\s*(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
  if (zipPatternA) {
    zipFolderQuery = zipPatternA[1];
    zipRecipientTarget = zipPatternA[2];
  }

  // Pattern A2: "there is a folder [name] so/then/and? select (it|that)? (and|then)? zip (it|that)? (and|then)? send (that|it)? to [recipient]"
  if (!zipFolderQuery) {
    const zipPatternA2 = clean.match(/^there\s+is\s+(?:a|an)\s+folder\s+(?:named\s+|called\s+|titled\s+)?["']?([^"'\n]+?)["']?\s+(?:so|then|and)?\s*(?:please\s+)?select\s+(?:that|it|this)?\s*(?:and|then|so)?\s*(?:zip|compress)\s+(?:it|that|this|the\s+folder)?\s*(?:and|then)?\s*(?:send|deliver|forward|share|dispatch)\s+(?:that|it|this)?\s*(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (zipPatternA2) {
      zipFolderQuery = zipPatternA2[1];
      zipRecipientTarget = zipPatternA2[2];
    }
  }

  // Pattern B: "(please )?(zip|compress) (the|that|this)? folder [name] (and|then|so) send (that|it)? to [recipient]"
  if (!zipFolderQuery) {
    const zipPatternB = clean.match(/^(?:please\s+)?(?:zip|compress)\s+(?:(?:a|an|the|that|this)\s+)?folder\s+["']?([^"'\n]+?)["']?\s+(?:and|then|so)\s*(?:send|deliver|forward|share|dispatch)\s+(?:that|it|this)?\s*(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (zipPatternB) {
      zipFolderQuery = zipPatternB[1];
      zipRecipientTarget = zipPatternB[2];
    }
  }

  // Pattern C: "(please )?(zip|compress) and send (the|that|this)? folder [name] to [recipient]"
  if (!zipFolderQuery) {
    const zipPatternC = clean.match(/^(?:please\s+)?(?:zip|compress)\s+and\s+(?:send|deliver|forward|share)\s+(?:(?:a|an|the|that|this)\s+)?(?:folder\s+)?["']?([^"'\n]+?)["']?\s+(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (zipPatternC) {
      zipFolderQuery = zipPatternC[1];
      zipRecipientTarget = zipPatternC[2];
    }
  }

  // Pattern D: "(please )?(zip|compress) [name] folder and send (that|it)? to [recipient]"
  if (!zipFolderQuery) {
    const zipPatternD = clean.match(/^(?:please\s+)?(?:zip|compress)\s+["']?([^"'\n]+?)["']?\s+folder\s+(?:and|then|so)\s*(?:send|deliver|forward|share|dispatch)\s+(?:that|it|this)?\s*(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (zipPatternD) {
      zipFolderQuery = zipPatternD[1];
      zipRecipientTarget = zipPatternD[2];
    }
  }

  // Pattern E: "there is a folder [name] zip it and send to [recipient]" (without "so")
  if (!zipFolderQuery) {
    const zipPatternE = clean.match(/^there\s+is\s+(?:a|an)\s+folder\s+["']?([^"'\n]+?)["']?\s+(?:please\s+)?(?:zip|compress)\s+(?:it|that|this)?\s*(?:and|then)?\s*(?:send|deliver|forward|share)\s+(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (zipPatternE) {
      zipFolderQuery = zipPatternE[1];
      zipRecipientTarget = zipPatternE[2];
    }
  }

  // Pattern F: Hindi / Hinglish: "[name] folder (ko)? zip (karke|karo) (aur)? [recipient] ko (bhejo|send karo|pathav)"
  if (!zipFolderQuery) {
    const zipPatternF = clean.match(/(?:wo\s+|voh\s+|yeh\s+)?(.+?)\s+folder\s*(?:ko)?\s*(?:zip|compress)\s*(?:karke|karo|kar)\s*(?:aur|ani)?\s*([a-zA-Z0-9_\s+@.-]+?)\s+(?:ko|la)\s+(?:send\s+karo|bhejo|pathav|pathva)$/i) ||
      clean.match(/folder\s+(.+?)\s*(?:ko)?\s*(?:zip|compress)\s*(?:karo|karke)\s*(?:aur|ani)?\s*([a-zA-Z0-9_\s+@.-]+?)\s+(?:ko|la)\s+(?:send\s+karo|bhejo|pathav|pathva)$/i);
    if (zipPatternF) {
      zipFolderQuery = zipPatternF[1];
      zipRecipientTarget = zipPatternF[2];
    }
  }

  if (zipFolderQuery && zipRecipientTarget) {
    zipFolderQuery = zipFolderQuery
      .replace(/^named\s+|^called\s+|^titled\s+/i, "")
      .replace(/[\[\]]/g, "")
      .trim();

    zipRecipientTarget = zipRecipientTarget
      .replace(/\s+(?:on|via)\s+whatsapp$/i, "")
      .replace(/[?.!,;:]+$/, "")
      .trim();

    if (zipFolderQuery && zipRecipientTarget && !/^(?:me|self|myself)$/i.test(zipRecipientTarget)) {
      return await zipAndSendFolder(zipFolderQuery, zipRecipientTarget);
    }
  }

  // Pattern G: Local Folder Zipping without recipient ("zip folder photos", "compress the folder projects")
  const localZipMatch =
    clean.match(/^(?:please\s+)?(?:zip|compress)\s+(?:(?:a|an|the|that|this)\s+)?folder\s+["']?([^"'\n]+?)["']?$/i) ||
    clean.match(/^there\s+is\s+(?:a|an)\s+folder\s+["']?([^"'\n]+?)["']?\s+(?:so|then)?\s*(?:please\s+)?(?:zip|compress)\s+(?:it|that|this)$/i);
  if (localZipMatch) {
    const localFolderQ = localZipMatch[1].replace(/[\[\]]/g, "").trim();
    if (localFolderQ) {
      const foundPath = findFolderOnSystem(localFolderQ);
      if (foundPath && fs.existsSync(foundPath)) {
        const folderName = path.basename(foundPath);
        try {
          const zipPath = await compressFolderToZip(foundPath);
          const stats = fs.statSync(zipPath);
          const sizeKB = (stats.size / 1024).toFixed(1);
          return {
            success: true,
            message: `📦 *[ORION OS — FOLDER COMPRESSED]* ✨💻\n\n• *Folder:* \`${folderName}\`\n• *Path:* \`${foundPath}\`\n• *Zip Archive:* \`${path.basename(zipPath)}\`\n• *Saved Location:* \`${zipPath}\` (${sizeKB} KB)\n• *Status:* Compressed folder into zip successfully! ✅`,
          };
        } catch (zErr) {
          return { success: false, message: `⚠️ Could not compress folder \`${folderName}\`: ${zErr.message}` };
        }
      } else {
        return { success: false, message: `⚠️ Could not locate folder "*${localFolderQ}*" on your PC.` };
      }
    }
  }

  // 0D. SELECT FILE / IMAGE / DOC / PDF ON PC & DISPATCH DIRECTLY TO RECIPIENT
  // ("there is a file Report AI so select that and send that to mummy", "select the file [name] and send to mummy", "send the file [name] to mummy")
  let fileQuery = null;
  let fileTypeHint = null;
  let recipientTarget = null;

  // Pattern A: "there is a (file|img|image|photo|doc|document|pdf)? [name] so/then select (that|it)? and send (that|it)? to [recipient]"
  const selPatternA = clean.match(/^there\s+is\s+(?:a|an)\s+(file|img|image|photo|doc|document|pdf)?\s*[,:]?\s*["']?([^"'\n]+?)["']?\s+(?:so|then|and)?\s*(?:please\s+)?select\s+(?:that|it|this|the\s+item|the\s+file)?\s*(?:and|then)?\s*(?:send|deliver|forward|share|dispatch)\s+(?:that|it|this)?\s*(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
  if (selPatternA) {
    fileTypeHint = selPatternA[1] || null;
    fileQuery = selPatternA[2];
    recipientTarget = selPatternA[3];
  }

  // Pattern B: "select (the)? (file|img|image|photo|doc|document|pdf)? [name] and send (that|it)? to [recipient]"
  if (!fileQuery) {
    const selPatternB = clean.match(/^(?:please\s+)?select\s+(?:(?:a|an|the|that|this)\s+)?(?:(file|img|image|photo|doc|document|pdf)\s+)?["']?([^"'\n]+?)["']?\s+(?:and|then|so)\s*(?:send|deliver|forward|share|dispatch)\s+(?:that|it|this)?\s*(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (selPatternB) {
      fileTypeHint = selPatternB[1] || null;
      fileQuery = selPatternB[2];
      recipientTarget = selPatternB[3];
    }
  }

  // Pattern C: "select and send (the)? (file|img|image|photo|doc|document|pdf)? [name] to [recipient]"
  if (!fileQuery) {
    const selPatternC = clean.match(/^(?:please\s+)?select\s+and\s+(?:send|deliver|forward|share)\s+(?:(?:a|an|the|that|this)\s+)?(?:(file|img|image|photo|doc|document|pdf)\s+)?["']?([^"'\n]+?)["']?\s+(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (selPatternC) {
      fileTypeHint = selPatternC[1] || null;
      fileQuery = selPatternC[2];
      recipientTarget = selPatternC[3];
    }
  }

  // Pattern D: "send (the)? (file|img|image|photo|doc|document|pdf) [name] to [recipient]"
  if (!fileQuery) {
    const selPatternD = clean.match(/^(?:please\s+)?(?:send|deliver|forward|share|dispatch)\s+(?:(?:a|an|the|that|this)\s+)?(file|img|image|photo|doc|document|pdf)\s+["']?([^"'\n]+?)["']?\s+(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (selPatternD) {
      fileTypeHint = selPatternD[1] || null;
      fileQuery = selPatternD[2];
      recipientTarget = selPatternD[3];
    }
  }

  // Pattern E: "send [name] (file|img|image|photo|doc|document|pdf) to [recipient]"
  if (!fileQuery) {
    const selPatternE = clean.match(/^(?:please\s+)?(?:send|deliver|forward|share|dispatch)\s+["']?([^"'\n]+?)["']?\s+(file|img|image|photo|doc|document|pdf)\s+(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (selPatternE) {
      fileQuery = selPatternE[1];
      fileTypeHint = selPatternE[2] || null;
      recipientTarget = selPatternE[3];
    }
  }

  // Pattern F: "there is a (file|img|doc|pdf) (named|called)? [name] and/so send (it|that)? to [recipient]"
  if (!fileQuery) {
    const selPatternF = clean.match(/^there\s+is\s+(?:a|an)\s+(file|img|image|photo|doc|document|pdf)\s+(?:named\s+|called\s+|titled\s+)?["']?([^"'\n]+?)["']?\s*(?:,|so|then|and)?\s*(?:send|deliver|forward|share|dispatch)\s+(?:that|it|this)?\s*(?:to\s+|with\s+)?([a-zA-Z0-9_\s+@.-]+)$/i);
    if (selPatternF) {
      fileTypeHint = selPatternF[1] || null;
      fileQuery = selPatternF[2];
      recipientTarget = selPatternF[3];
    }
  }

  // Pattern G: Hindi/Hinglish "[name] (file|img|pdf) select karke/aur mummy ko bhejo"
  if (!fileQuery) {
    const selPatternG = clean.match(/(?:wo\s+|voh\s+|yeh\s+)?(.+?)\s+(file|img|image|photo|doc|document|pdf)?\s*(?:select\s+(?:karo|karke)\s+aur\s+)?([a-zA-Z0-9_\s+@.-]+?)\s+(?:ko|la)\s+(?:send\s+karo|bhejo|pathav|pathva)$/i);
    if (selPatternG && !/^(?:message|msg|text)$/i.test(selPatternG[2])) {
      fileQuery = selPatternG[1];
      fileTypeHint = selPatternG[2] || null;
      recipientTarget = selPatternG[3];
    }
  }

  if (fileQuery && recipientTarget) {
    // Safety check: If the matched query refers to a folder or zipping, redirect directly to zipAndSendFolder
    if (/\bfolder\b/i.test(fileQuery) || /\bzip\b/i.test(fileQuery)) {
      const cleanFolderQ = fileQuery
        .replace(/^folder\s+/i, "")
        .replace(/\s+folder$/i, "")
        .replace(/\bso\s+zip\s+(?:that|it|this)?\b/i, "")
        .replace(/\bzip\s+(?:that|it|this)?\b/i, "")
        .replace(/[\[\]]/g, "")
        .trim();
      if (cleanFolderQ) {
        console.log(`🔄 [ORION OS] Routing folder zip request "${cleanFolderQ}" -> ${recipientTarget}`);
        return await zipAndSendFolder(cleanFolderQ, recipientTarget);
      }
    }

    fileQuery = fileQuery
      .replace(/^(?:file|img|image|photo|doc|document|pdf)(?:,\s*(?:file|img|image|photo|doc|document|pdf))*\s+/i, "")
      .replace(/^named\s+|^called\s+|^titled\s+/i, "")
      .replace(/[\[\]]/g, "")
      .trim();

    recipientTarget = recipientTarget
      .replace(/\s+(?:on|via)\s+whatsapp$/i, "")
      .replace(/[?.!,;:]+$/, "")
      .trim();

    if (fileQuery && recipientTarget && !/^(?:me|self|myself)$/i.test(recipientTarget)) {
      return await selectAndSendFile(fileQuery, recipientTarget, fileTypeHint);
    }
  }

  // 1. BULK SCREENSHOT DELETION ("Delete all screen shots", "delete all screenshots", "remove screenshots", etc.)
  if (
    /(?:delete|remove|clear|clean|wipe|erase|purge)\s+(?:all\s+)?(?:screen\s*shots?|screenshots?|captures?|snips?)\b/i.test(clean) ||
    /^(?:delete|remove|clear|clean|wipe)\s+(?:all\s+)?(?:screen\s*shots?|screenshots?|snips?)(?:\s+(?:in|on|from)\s+([a-zA-Z0-9_ -]+))?$/i.test(clean) ||
    /(?:screen\s*shots?|screenshots?)\s+(?:delete|remove|clear|clean|wipe|hatao|uda do|saaf)/i.test(clean) ||
    /^(?:delete|remove|clear|clean)\s+screenshots?$/i.test(clean)
  ) {
    let targetFolder = null;
    if (/in\s+downloads?|from\s+downloads?|on\s+downloads?/i.test(clean)) targetFolder = "downloads";
    else if (/in\s+desktop|from\s+desktop|on\s+desktop/i.test(clean)) targetFolder = "desktop";
    else if (/in\s+pictures?|from\s+pictures?|on\s+pictures?/i.test(clean)) targetFolder = "pictures";
    else if (lastOpenedTarget && !/all/i.test(clean)) targetFolder = lastOpenedTarget;

    console.log(`🗑️ [ORION OS] Bulk screenshot delete: Target "${targetFolder || 'all standard locations'}"`);
    return await deleteScreenshots(targetFolder);
  }

  // 1B. BULK PATTERN FILE DELETION (e.g. "delete all pdfs", "delete all images in downloads", "delete all zip files")
  const bulkPatternMatch =
    clean.match(/^(?:delete|remove|clear|clean|wipe)\s+(?:all\s+)?(pdfs?|images?|photos?|videos?|zip|zips?|mp4|docx?|txt|csv|xlsx|excel|png|jpg|jpeg)(?:\s+(?:files?|documents?))?(?:\s+(?:in|on|from)\s+([a-zA-Z0-9_ -]+))?$/i);

  if (bulkPatternMatch) {
    const fileType = bulkPatternMatch[1].trim();
    const targetFolder = bulkPatternMatch[2] ? bulkPatternMatch[2].trim() : (lastOpenedTarget || "downloads");
    console.log(`🗑️ [ORION OS] Pattern delete matched: "${fileType}" in ${targetFolder}`);
    return await deleteFilesByPattern(fileType, targetFolder);
  }

  // 1C. RENAME / MOVE SINGLE FILE OR FOLDER
  const explicitRenameToMatch =
    clean.match(/^(?:rename|move|change\s+name\s+of)\s+(.+?)\s+(?:to|as|into)\s+(.+)$/i);

  const pronounRenameMatch =
    clean.match(/^(?:rename|move)\s+(that\s+folder|this\s+folder|the\s+folder|created\s+folder|that\s+created\s+folder|the\s+created\s+folder|newly\s+created\s+folder|last\s+folder|recent\s+folder|that\s+file|this\s+file|the\s+file|created\s+file|it|that|this)\s+(?:to\s+|as\s+)?(.+)$/i);

  const changeNameMatch =
    clean.match(/^(?:change\s+name|change\s+folder\s+name|change\s+file\s+name)\s+(?:to\s+)?(.+)$/i);

  if (explicitRenameToMatch) {
    const oldName = explicitRenameToMatch[1].trim();
    const newName = explicitRenameToMatch[2].trim();
    console.log(`✏️ [ORION OS] Explicit rename matched: "${oldName}" -> "${newName}"`);
    return await renameItem(oldName, newName, history);
  } else if (pronounRenameMatch) {
    const oldName = pronounRenameMatch[1].trim();
    const newName = pronounRenameMatch[2].trim();
    console.log(`✏️ [ORION OS] Pronoun rename matched: "${oldName}" -> "${newName}"`);
    return await renameItem(oldName, newName, history);
  } else if (changeNameMatch) {
    const newName = changeNameMatch[1].trim();
    console.log(`✏️ [ORION OS] Change name matched: "that folder" -> "${newName}"`);
    return await renameItem("that folder", newName, history);
  }

  // 1D. STRUCTURED / BATCH RENAME ALL FILES IN FOLDER
  const isStructureRenameMatch =
    !/\s+(?:to|as|into)\s+/i.test(clean) &&
    !/^(?:rename|move)\s+(?:that|this|the|created|my|our)\s+(?:folder|file|directory|doc)/i.test(clean) &&
    (
      /(?:structure|organize)\s+(?:all\s+)?(?:files?\s+in\s+|everything\s+in\s+)?([a-zA-Z0-9_ -]+)(?:\s+folder)?/i.test(clean) ||
      /(?:name|rename|structure|organize|format)\s+(?:everything|every\s+thing|all|all\s+files?|the\s+files?|files?|items?|all\s+items?)\s*(?:in|on|of|from)?\s*(?:the\s+)?(downloads?|desktop|documents?|temp|workspace|pictures?|[a-zA-Z0-9_ -]+)/i.test(clean) ||
      /^(?:structure|organize)\s+(?:the\s+)?(downloads?|desktop|documents?|temp|workspace|pictures?)(?:\s+folder)?$/i.test(clean) ||
      /^(?:name|rename|structure|organize)\s+(?:it\s+)?(?:again|everything|every\s+thing|all\s+files?)$/i.test(clean)
    );

  if (isStructureRenameMatch) {
    let targetFolder = "downloads";
    if (/desktop/i.test(clean)) targetFolder = "desktop";
    else if (/document|doc/i.test(clean)) targetFolder = "documents";
    else if (/picture|photo/i.test(clean)) targetFolder = "pictures";
    else if (/temp/i.test(clean)) targetFolder = "temp";
    else if (/workspace|project/i.test(clean)) targetFolder = "workspace";
    else if (lastOpenedTarget) targetFolder = lastOpenedTarget;
    else {
      const folderMatch = clean.match(/(?:in|on|of|from|folder)\s+([a-zA-Z0-9_ -]+?)(?:\s+folder|\s+in\s+structured|\s+structured|\s+clean|\s+numbered|$)/i);
      if (folderMatch) {
        targetFolder = folderMatch[1].trim();
      }
    }
    if (/ex|example/i.test(targetFolder)) targetFolder = "downloads";
    let style = "clean";
    if (/numbered|sequential|numbers?|serial|sequence|number\s*wise|indexing|order/i.test(clean)) style = "numbered";
    if (/dated|date/i.test(clean)) style = "dated";

    console.log(`📁 [ORION OS] Batch structured rename in folder: "${targetFolder}" (Style: ${style})`);
    return await structureAndRenameFolder(targetFolder, style);
  }

  // 2. DELETE SPECIFIC FILE
  // Only bypass if the user is asking to delete/unsend a chat or WhatsApp message (handled by WhatsApp unsend/CRM logic)
  if (/^(?:delete|remove|erase|unsend|recall)\s+.*(?:message|msg|text|whatsapp\s+chat|chat)\b/i.test(clean)) {
    return null;
  }

  const specificDeleteMatch =
    clean.match(/^(?:delete|remove|erase)\s+(?:(?:that|the|this|specific)\s+)?(?:file\s+(?:called\s+|named\s+)?|folder\s+(?:called\s+|named\s+)?|doc\s+)?([^\s\n"']+(?:\s+[^\s\n"']+)?)(?:\s+(?:in|on)\s+([a-zA-Z0-9_-]+))?$/i);

  if (specificDeleteMatch && !/^(?:that\s+message|sent\s+message|last\s+message|message|msg|client\s+data|all\s+data|recycle\s*bin|it|downloads|desktop|documents)$/i.test(specificDeleteMatch[1].trim())) {
    const fileTarget = specificDeleteMatch[1].trim();
    const folderTarget = specificDeleteMatch[2] ? specificDeleteMatch[2].trim() : null;
    console.log(`🗑️ [ORION OS] Specific file delete: "${fileTarget}" in ${folderTarget || 'auto'}`);
    return await deleteSpecificFile(fileTarget, folderTarget);
  }

  // 3. CREATE FILE
  const createFileMatch =
    clean.match(/(?:create|make|write|generate)\s+(?:a\s+)?file\s+(?:named\s+|called\s+)?([^\s\n"']+(?:\.[a-zA-Z0-9]+)?)(?:\s+(?:on\s+desktop|in\s+downloads|in\s+documents))?\s*(?:with\s+(?:content|text|data)?|saying|containing)?\s*(?:["':])?\s*([\s\S]*)/i);

  if (createFileMatch && !/company\s+pdf|proposal\s+pdf|custom\s+document/i.test(clean)) {
    const fileName = createFileMatch[1].trim();
    let content = createFileMatch[2] ? createFileMatch[2].trim().replace(/^["':\s]+|["'\s]+$/g, "") : "";
    if (fileName && fileName.includes(".")) {
      console.log(`📝 [ORION OS] Create file direct matched: "${fileName}"`);
      return await createFile(fileName, content);
    }
  }

  // 4. CREATE FOLDER
  const createFolderMatch =
    clean.match(/^(?:create|make|new)\s+(?:a\s+)?(?:folder|directory|dir)\s+(?:named\s+|called\s+)?(.+)$/i) ||
    clean.match(/^mkdir\s+(.+)$/i);

  if (createFolderMatch) {
    const folderName = createFolderMatch[1].trim().replace(/^["']|["']$/g, "");
    console.log(`📁 [ORION OS] Create folder direct matched: "${folderName}"`);
    return await createFolder(folderName);
  }

  // 6. READ / VIEW FILE CONTENT
  const readFileMatch =
    clean.match(/^(?:read|view|show|cat|display)\s+(?:file\s+|the\s+content\s+of\s+file\s+|content\s+of\s+)?([^\s\n"']+\.[a-zA-Z0-9]+)$/i);

  if (readFileMatch) {
    const fileToRead = readFileMatch[1].trim();
    console.log(`📖 [ORION OS] Read file matched: "${fileToRead}"`);
    return await readFileContent(fileToRead);
  }

  // 7. LIST FILES IN FOLDER
  const listDirMatch =
    clean.match(/^(?:list\s+files|show\s+files|dir|ls)(?:\s+(?:in|on|of)\s+(.+))?$/i);

  if (listDirMatch) {
    const targetDir = listDirMatch[1] ? listDirMatch[1].trim() : "desktop";
    console.log(`📂 [ORION OS] List directory matched: "${targetDir}"`);
    return await listDirectory(targetDir);
  }

  // 8. CLEAR FOLDER / "CLEAR IT" / "EMPTY DOWNLOADS" / "CLEAR DOWNLOADS"
  if (
    /^(?:clear\s+it|empty\s+it|delete\s+all|delete\s+files|clean\s+it|wipe\s+it|clear\s+all|clean\s+folder)$/i.test(lower) ||
    /(?:clear|empty|clean|wipe|delete\s+all\s+files\s+in)\s+(?:the\s+)?(?:downloads?|documents?|desktop|temp|temporary)\b/i.test(lower) ||
    /^(?:clear|empty|clean)\s+downloads?$/i.test(lower)
  ) {
    let targetFolder = "downloads";
    if (lower.includes("desktop")) targetFolder = "desktop";
    else if (lower.includes("document") || lower.includes("doc")) targetFolder = "documents";
    else if (lower.includes("temp")) targetFolder = "temp";
    else if (lastOpenedTarget) targetFolder = lastOpenedTarget;

    console.log(`🗑️ [ORION OS] Executing real folder clear on: ${targetFolder}...`);
    return await clearFolderFiles(targetFolder);
  }

  // 9. CLEAR RECYCLE BIN
  if (
    /(?:clear|empty|clean|purge|delete|wipe)\s+(?:the\s+)?(?:recycle\s*bin|trash\s*bin|trash|bin\b)/i.test(lower) ||
    /recycle\s*bin\s+(?:clear|empty|clean|karo|kar|saaf|khali)/i.test(lower) ||
    /^(?:clear|empty)\s+bin$/i.test(lower)
  ) {
    console.log(`🧹 [ORION OS] Executing Clear Recycle Bin on host PC...`);
    return await clearRecycleBin();
  }

  // 10. PC STATUS / SPECS / HEALTH / BATTERY
  if (
    /^(?:#pc|#status|#specs|pc\s+status|pc\s+stats|system\s+status|system\s+info|pc\s+info|pc\s+specs|hardware\s+specs|pc\s+health|disk\s+space|ram\s+usage|cpu\s+usage|battery|how\s+is\s+my\s+pc)$/i.test(lower) ||
    /(?:check|show|tell\s+me|get)\s+(?:my\s+)?(?:pc\s+status|system\s+status|pc\s+stats|system\s+specs|storage|ram|cpu|battery)\b/i.test(lower) ||
    /pc\s+(?:ka\s+)?status/i.test(lower)
  ) {
    console.log(`💻 [ORION OS] Fetching PC hardware & system status...`);
    return await getPCStatus();
  }

  // 11. LOCK PC
  if (
    /^(?:lock\s+pc|lock\s+my\s+pc|lock\s+screen|lock\s+computer|lock\s+laptop|#lock)$/i.test(lower) ||
    /(?:lock|lock\s+up)\s+(?:my\s+)?(?:pc|laptop|computer|screen)\b/i.test(lower) ||
    /(?:pc|screen|laptop)\s+(?:lock\s*karo|lock\s*kar)/i.test(lower)
  ) {
    console.log(`🔒 [ORION OS] Locking PC workstation...`);
    return await lockPC();
  }

  // 11B. CLIPBOARD SYNCHRONIZATION
  const clipRes = handleClipboardCommand(clean);
  if (clipRes) return clipRes;

  // 11C. PROCESS & TASK MANAGEMENT (running apps, kill app)
  const procRes = handleProcessCommand(clean);
  if (procRes) return procRes;

  // 11D. REMOTE FILE DOWNLOADER
  const dlRes = await handleDownloadCommand(clean);
  if (dlRes) return dlRes;

  // 11E. MEDIA & AUDIO CONTROLLER (play/pause, next track, previous track)
  const mediaRes = handleMediaCommand(clean);
  if (mediaRes) return mediaRes;

  // 11F. WEBCAM SECURITY SNAPSHOT & SURVEILLANCE
  const camRes = await handleWebcamCommand(clean);
  if (camRes) return camRes;

  // 11G. WEBCAM SENTINEL & MOTION DETECTION (arm security, disarm security)
  const sentinelRes = await handleSentinelCommand(clean);
  if (sentinelRes) return sentinelRes;

  // 11H. HARDWARE & BATTERY SENTINEL (battery status, power status, check cpu)
  const hwRes = await handleHardwareSentinelCommand(clean);
  if (hwRes) return hwRes;

  // 11I. ONE-TAP WORKSTATION SCENES (gaming mode, work mode, leaving desk, movie mode)
  const sceneRes = await handleWorkstationSceneCommand(clean);
  if (sceneRes) return sceneRes;

  // 11J. UNIVERSAL VIDEO & AUDIO DOWNLOADER (YouTube, Instagram Reels, Twitter, TikTok)
  const mediaDlRes = await handleMediaDownloadCommand(clean);
  if (mediaDlRes) return mediaDlRes;

  // 12. SCREENSHOT / SCREEN CAPTURE OR OPEN SCREENSHOT
  if (
    /(?:screenshot|capture)\s+(?:of\s+)?(?:active\s+window|front\s+window|foreground\s+window|current\s+window)\b/i.test(lower) ||
    /^(?:screenshot\s+window|active\s+window\s+screenshot)$/i.test(lower)
  ) {
    console.log(`📸 [ORION OS] Capturing active window screenshot...`);
    return await captureDesktopScreenshot(false, "active_window");
  }

  const monMatch = lower.match(/(?:screenshot|capture)\s+(?:of\s+)?monitor\s+(\d+)/i);
  if (monMatch) {
    console.log(`📸 [ORION OS] Capturing monitor ${monMatch[1]} screenshot...`);
    return await captureDesktopScreenshot(false, `monitor_${monMatch[1]}`);
  }

  const isOpenScreenshotCmd =
    /(?:open|show|view|display|see|launch|kholo|dikhao|dekho)\s+(?:me\s+)?(?:that\s+|the\s+|this\s+|my\s+|our\s+)?(?:last\s+|recent\s+|new\s+|newly\s+|already\s+|just\s+)?(?:taken\s+)?(?:screen\s*shots?|screenshots?|scrrenshots?|screenshorts?|screenshoots?|screnshots?|snap|snip)(?:\s+(?:now\s+)?(?:taken|captured|clicked|le\s+rakha|liya|hua)?)*(?:\s+now)?\b/i.test(lower) ||
    /(?:screen\s*shots?|screenshots?|scrrenshots?|screenshorts?|screenshoots?|screnshots?|snap)\s*(?:open|show|dikhao|dekho|kholo|display|view)\b/i.test(lower) ||
    /(?:jo\s+)?(?:screen\s*shots?|screenshots?|scrrenshots?|screenshorts?|screenshoots?|screnshots?)\s*(?:liya|capture\s*kiya|khicha)\s*(?:wo\s+)?(?:open|show|dikhao|dekho|kholo)/i.test(lower) ||
    /^(?:open|show|view|display|see)\s+(?:the\s+|that\s+|this\s+)?(?:screen\s*shot|screenshot|scrrenshot|screenshort|screenshoot|screnshot)$/i.test(lower) ||
    /^(?:open|show|view|display)\s+(?:that\s+|the\s+)?(?:photo|picture|image|pic)\s+(?:now\s+)?(?:taken|captured|clicked)(?:\s+now)?$/i.test(lower);

  if (isOpenScreenshotCmd) {
    console.log(`🖼️ [ORION OS] Open screenshot command matched for: "${clean}"`);
    return await openLastScreenshot();
  }

  if (
    /^(?:screenshot|take\s+screenshot|capture\s+screen|pc\s+screenshot|screen\s+capture|desktop\s+screenshot|send\s+screenshot|screen\s+shot|#screenshot)$/i.test(lower) ||
    /(?:take|capture|send|get)\s+(?:a\s+)?(?:screenshot|screen\s+capture|snap)\b/i.test(lower) ||
    /(?:screenshot|screen\s*shot)\s*(?:le|lo|karo|kar|capture|send)/i.test(lower)
  ) {
    const shouldAlsoOpen = /(?:and\s+)?(?:open|show|display|view|dikhao)\b/i.test(lower);
    console.log(`📸 [ORION OS] Capturing desktop screenshot${shouldAlsoOpen ? " and opening it" : ""}...`);
    return await captureDesktopScreenshot(shouldAlsoOpen);
  }

  // 12B. CREATED / REFERENCED FOLDER EXPLICIT MATCH (e.g. "jo folder banaya wo kholo", "open that created folder")
  const isCreatedFolderCmd =
    /(?:jo\s+folder\s+(?:banaya|create\s+kiya)|bana\s+hua\s+folder|banaya\s+hua\s+folder)\s*(?:wo\s+)?(?:kholo|open\s*karo|open|dikhao)/i.test(clean) ||
    /(?:kholo|open\s*karo|open|dikhao)\s+(?:wo\s+)?(?:jo\s+folder\s+(?:banaya|create\s+kiya)|bana\s+hua\s+folder|created\s+folder)/i.test(clean);

  if (isCreatedFolderCmd) {
    console.log(`📁 [ORION OS] Created folder open matched for: "${clean}"`);
    return await openItem("that folder", history);
  }

  // 12C. BACK TO WORK ROUTINE (WhatsApp + ChatGPT + File Explorer)
  const isBackToWork =
    /^(?:back\s+to\s+work|get\s+back\s+to\s+work|let'?s\s+get\s+back\s+to\s+work|time\s+to\s+work|work\s+mode|back\s+to\s+work\s+mode|start\s+work|start\s+working|wapas\s+kaam\s*pe|kaam\s*pe\s+wapas|kaam\s+shuru\s*karo?)$/i.test(clean) ||
    /(?:back\s+to\s+work|get\s+back\s+to\s+work|wapas\s+kaam\s*pe)/i.test(clean) ||
    /(?:open|launch)\s+whatsapp[,\s]+(?:and\s+)?chatgpt[,\s]+(?:and\s+)?(?:file|files|explorer)/i.test(clean) ||
    /(?:whatsapp[,\s]+(?:and\s+)?chatgpt[,\s]+(?:and\s+)?(?:file|files|explorer))\s+(?:open|kholo|launch)/i.test(clean);

  if (isBackToWork) {
    console.log(`💼 [ORION OS] "Back to Work" workspace setup triggered by: "${clean}"`);
    return await handleBackToWorkRoutine();
  }

  // 12D. THE END / SIGN-OFF ROUTINE (Close All Apps + PC Shutdown)
  const isTheEnd =
    /^(?:the\s+end|the\s+end\s+mode|end\s+of\s+(?:the\s+)?day|end\s+day|wrap\s+up|wrap\s+up\s+for\s+today|pack\s+up|khatam\s+karo)$/i.test(clean) ||
    /^(?:the\s+end)$/i.test(clean) ||
    /(?:the\s+end)/i.test(clean) ||
    /(?:close\s+all\s+(?:the\s+)?(?:apps?|windows?|programs?|everything)\s+and\s+shutdown(?:\s+pc)?)/i.test(clean) ||
    /(?:shutdown(?:\s+pc)?\s+and\s+close\s+all(?:\s+apps?)?)/i.test(clean);

  if (isTheEnd) {
    console.log(`🌙 [ORION OS] "The End" routine triggered by: "${clean}"`);
    return await handleTheEndRoutine();
  }

  // 13. OPEN / LAUNCH APPS, FILES, FOLDERS OR WEBSITES (English + Conversational Hindi/Hinglish)
  // e.g. "bhai mere laptop ka calculator khol de", "mere laptop ka notepad khol do", "calculator khol de", "open calculator"
  const hinglishOpenMatch =
    clean.match(/^(?:bhai\s+|yaar\s+|bro\s+|orion\s+|hey\s+orion\s+)?(?:mere\s+|mera\s+)?(?:laptop|pc|computer|system)?(?:\s+(?:ka|mein|me|pe|par))?\s*([a-zA-Z0-9_ -]+?)\s*(?:ko)?\s+(?:khol\s*de|khol\s*do|khol|kholo|open\s*kar\s*de|open\s*kar\s*do|open\s*karo|open\s*kar|chalu\s*kar\s*de|chalu\s*kar\s*do|chalu\s*karo|chalu\s*kar|start\s*kar\s*de|start\s*kar\s*do|start\s*karo|launch\s*kar\s*de|launch\s*karo)$/i) ||
    clean.match(/(?:khol\s*de|khol\s*do|khol|kholo|open\s*kar\s*de|open\s*karo|chalu\s*kar\s*de|chalu\s*karo)\s+(?:mere\s+laptop\s+ka\s+|laptop\s+ka\s+|pc\s+ka\s+)?([a-zA-Z0-9_ -]+)$/i);

  const openMatch = hinglishOpenMatch ||
    clean.match(/^(?:open|launch|start|show\s+me|chalu\s+kar|kholo|khol\s*de|khol\s*do)\s+(.+)$/i) ||
    clean.match(/(?:open|launch)\s+([a-zA-Z0-9_ -]+)\s+(?:on\s+my\s+pc|on\s+pc|folder|app|file)/i) ||
    clean.match(/^([a-zA-Z0-9_ -]+?)\s+(?:open|launch|start|chalu)\s*(?:kar|karo|kar\s*do|karo\s*na|kar\s*de)?$/i) ||
    clean.match(/^([a-zA-Z0-9_ -]+?)\s+(?:kholo|khol\s*de|khol\s*do|khol)$/i);

  if (openMatch) {
    let rawTarget = (openMatch[1] || "").trim();
    // Clean conversational prefixes from rawTarget if any remain
    rawTarget = rawTarget.replace(/^(?:mere\s+|mera\s+)?(?:laptop|pc|computer)?(?:\s+(?:ka|mein|me))?\s*/i, "").trim();
    if (rawTarget &&
        !/^(?:for\s+discussion|ticket|inquiry|deal|pdf\s+to|proposal\s+to|messaging|replying|reply\s+to|messaging\s+to)\b/i.test(rawTarget) &&
        !/^(?:all\s+my\s+schedules?|my\s+schedules?|all\s+schedules?|schedules?|calendar|events?|meetings?|busy\s+slots?|exam|exams|test|tests)\b/i.test(rawTarget) &&
        !/\b(?:expense|expenses|expence|budget|kharcha|karcha|email|mail|inbox|reply|replies|exam|exams|test|tests)\b/i.test(rawTarget)) {
      console.log(`🚀 [ORION OS] Opening: "${rawTarget}"...`);
      return await openItem(rawTarget, history);
    }
  }

  // 14. CLOSE / KILL CURRENT FRONT APP OR SPECIFIC APPS VIA ALT + F4 ("close current app", "close currently opened app in the front", "close it", "alt f4", "close chrome", etc.)
  const isFrontAppClose =
    /^(?:alt\s*\+?\s*f4|press\s+alt\s*\+?\s*f4|hit\s+alt\s*\+?\s*f4|send\s+alt\s*\+?\s*f4)$/i.test(clean) ||
    /^(?:close|kill|stop|terminate|exit|quit|shut\s+down|shut|band\s+karo|band\s+kar\s+do|band\s+kar\s+de|hatao)\s+(?:the\s+)?(?:currently\s+|current\s+|active\s+|foreground\s+|front\s+|top\s+)?(?:open|opened|opend\s+)?(?:app|application|window|process|program)?(?:\s+(?:in|on|at)\s+(?:the\s+)?(?:front|foreground|top|screen))?$/i.test(clean) ||
    /(?:close|band\s+karo|band\s+kar\s+do|band\s+kar\s+de|hatao)\s+(?:the\s+)?(?:currently\s+)?(?:open|opened|opend)\s+(?:app|application|window)(?:\s+(?:in|on)\s+(?:the\s+)?front)?/i.test(clean) ||
    /(?:close|band\s+karo|band\s+kar\s+do|band\s+kar\s+de|hatao)\s+(?:the\s+)?(?:current\s+app|current\s+window|active\s+app|active\s+window|front\s+app|front\s+window|foreground\s+app|foreground\s+window|app\s+in\s+front|window\s+in\s+front|app\s+in\s+the\s+front|window\s+in\s+the\s+front)/i.test(clean) ||
    /^(?:current\s+app|front\s+app|active\s+app|active\s+window|front\s+window)\s+(?:band\s+karo|band\s+kar\s+do|band\s+kar\s+de|hatao|close|exit|quit)$/i.test(clean);

  if (isFrontAppClose) {
    console.log(`🛑 [ORION OS] Executing Alt + F4 / Close on active front window...`);
    return await sendAltF4();
  }

  const hinglishCloseMatch =
    clean.match(/^(?:bhai\s+|yaar\s+|bro\s+|orion\s+)?(?:mere\s+|mera\s+)?(?:laptop|pc|computer)?(?:\s+(?:ka|mein|me))?\s*([a-zA-Z0-9_ -]+?)\s*(?:ko)?\s+(?:band\s*kar\s*de|band\s*kar\s*do|band\s*karo|band\s*kar|close\s*kar\s*de|close\s*kar\s*do|close\s*karo|close\s*kar|kill\s*kar\s*de|kill\s*karo)$/i);

  const closeMatch = hinglishCloseMatch ||
    clean.match(/^(?:close|kill|stop|terminate|exit|quit|shut\s+down|shut|band\s+karo|band\s+kar\s+do|band\s+kar\s+de|hatao|band\s+kar\s+ise|ise\s+band\s+karo)(?:\s+(.+))?$/i) ||
    clean.match(/(?:close|kill|terminate|exit|quit)\s+(?:the\s+)?([a-zA-Z0-9_ -]+)\s*(?:app|application|process|window|now)?$/i);

  if (closeMatch) {
    let rawTarget = (closeMatch[1] || "").trim();
    rawTarget = rawTarget.replace(/^(?:mere\s+|mera\s+)?(?:laptop|pc|computer)?(?:\s+(?:ka|mein|me))?\s*/i, "").trim();
    if (!/^(?:deal|quote|discussion|follow-up|scheduler|reminder)$/i.test(rawTarget)) {
      console.log(`🛑 [ORION OS] Close requested for: "${rawTarget || 'current/last app'}" via Alt + F4`);
      return await closeApp(rawTarget, history);
    }
  }

  // 15. POWER MANAGEMENT
  if (/^(?:sleep\s+pc|hibernate\s+pc|restart\s+pc|shutdown\s+pc|turn\s+off\s+pc|cancel\s+shutdown)$/i.test(lower)) {
    console.log(`🔌 [ORION OS] Executing Power Management: "${lower}"...`);
    return await handlePowerManagement(lower);
  }

  // 16. VOLUME / AUDIO CONTROL
  if (/(?:mute|unmute)\s+(?:pc|laptop|sound|audio|volume)|(?:volume\s+(?:up|down|increase|decrease)|increase\s+volume|decrease\s+volume)/i.test(lower)) {
    console.log(`🔊 [ORION OS] Adjusting PC audio volume...`);
    return await handleVolumeControl(lower);
  }

  // 17. DIRECT COMMAND EXECUTION (#exec, #cmd, #ps)
  if (/^#(?:exec|cmd|ps)\s+(.+)$/i.test(clean)) {
    const rawCmd = clean.replace(/^#(?:exec|cmd|ps)\s+/i, "").trim();
    console.log(`⚡ [ORION OS] Executing custom shell command: "${rawCmd}"`);
    const res = await runPowerShell(rawCmd);
    const output = res.output ? res.output.substring(0, 1500) : "(No output returned)";
    return {
      success: res.success,
      message: `⚡ *[ORION OS — COMMAND EXECUTED]* 💻\n\n\`\`\`powershell\n${rawCmd}\n\`\`\`\n\n📋 *Output:*\n\`\`\`\n${output}\n\`\`\``
    };
  }

  // 17B. ORION CURSOR ANIMATION & OVERLAY CONTROL
  if (/(?:cursor\s+overlay|desktop\s+cursor|cursor\s+animation|enable\s+cursor|start\s+cursor)/i.test(lower)) {
    const scriptPath = path.join(__dirname, "desktopCursorOverlay.ps1");
    exec(`powershell -WindowStyle Hidden -ExecutionPolicy Bypass -File "${scriptPath}"`);
    return {
      success: true,
      message: `🎯 *[ORION OS — DESKTOP CURSOR OVERLAY]* ✨\n\n• *Status:* Desktop Click-Through Animated Cursor Activated!\n• *Listening (Idle):* Light Blue Halo\n• *Hearing Command:* Red Pulse\n• *Executing:* Red & Green Dual Orbit`
    };
  }

  // 18. AI FALLBACK FOR NATURAL DESKTOP & FILE INSTRUCTIONS (OPTIONAL)
  if (/file|folder|create|delete|rename|read|write|search|find|make|remove|desktop|downloads|documents|pictures|screenshot|structure|organize|close|exit|quit|app|alt\s*f4/i.test(lower)) {
    try {
      const aiResult = await resolveDynamicAIOrionAction(clean, history);
      if (aiResult) return aiResult;
    } catch (aiErr) {
      console.warn("Orion OS dynamic action note:", aiErr.message);
    }
  }

  return null;
}

module.exports = {
  handleOrionOSCommand,
  isProtectedSystemFolder,
  structureAndRenameFolder,
  deleteSpecificFile,
  deleteScreenshots,
  deleteFilesByPattern,
  createFile,
  createFolder,
  deleteItem,
  renameItem,
  readFileContent,
  listDirectory,
  searchFiles,
  clearFolderFiles,
  clearRecycleBin,
  getPCStatus,
  lockPC,
  captureDesktopScreenshot,
  openLastScreenshot,
  openItem,
  handleBackToWorkRoutine,
  handleTheEndRoutine,
  launchFolderInExplorer,
  launchAppViaWindowsSearch,
  closeApp,
  sendAltF4,
  handlePowerManagement,
  handleVolumeControl,
  runPowerShell,
  writeDocumentInNotepad,
  findFileOnSystem,
  selectAndSendFile,
  findFolderOnSystem,
  compressFolderToZip,
  zipAndSendFolder,
  getClipboardText,
  setClipboardText,
  listRunningApps,
  killProcess,
  downloadFileFromUrl,
  sendMediaKey,
  captureWebcamSnapshot,
  armSentinel,
  disarmSentinel,
  isSentinelArmed,
  getHardwareTelemetry,
  activateGamingMode,
  activateWorkMode,
  activateLeavingDeskMode,
  activateMovieMode,
  downloadMediaFromUrl,
  scanImageToDocument,
  isOrionSleeping,
  setOrionSleep,
};
