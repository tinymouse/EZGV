const { app, BrowserWindow, ipcMain, dialog, protocol, net, shell, nativeImage, screen } = require('electron');
const path = require('path');
const fs = require('fs');
const { autoUpdater } = require('electron-updater');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const ftp = require('basic-ftp');

ipcMain.handle('delete-file', async (event, filePath) => {
    try {
        // Move the image to trash
        await shell.trashItem(filePath);

        // Also move the label file if it exists
        const labelPath = `${filePath}.json`;
        if (fs.existsSync(labelPath)) {
            await shell.trashItem(labelPath);
        }

        return { success: true };
    } catch (error) {
        console.error('Trash item failed:', error);
        return { success: false, error: error.message };
    }
});
const url = require('url');

// 1. プロトコルの特権登録 (アプリの準備が整う前に必要)
protocol.registerSchemesAsPrivileged([
    {
        scheme: 'local-image',
        privileges: {
            standard: true,
            secure: true,
            supportFetchAPI: true,
            bypassCSP: true,
            stream: true
        }
    }
]);

let mainWindow;

// Settings management
const settingsPath = path.join(app.getPath('userData'), 'settings.json');

function loadSettings() {
    try {
        if (fs.existsSync(settingsPath)) {
            return JSON.parse(fs.readFileSync(settingsPath, 'utf-8'));
        }
    } catch (e) {
        console.error('Failed to load settings', e);
    }
    return {};
}

function saveSettings(settings) {
    try {
        const currentSettings = loadSettings();
        const newSettings = { ...currentSettings, ...settings };
        fs.writeFileSync(settingsPath, JSON.stringify(newSettings, null, 2));
    } catch (e) {
        console.error('Failed to save settings', e);
    }
}

function setupAutoUpdater() {
    autoUpdater.autoDownload = false;

    // ログ設定（開発時確認用）
    autoUpdater.logger = require("electron-log");
    autoUpdater.logger.transports.file.level = "info";

    autoUpdater.on('error', (error) => {
        console.error('Update error:', error);
    });

    autoUpdater.on('update-available', (info) => {
        dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'アップデートあり',
            message: `新しいバージョン ${info.version} が利用可能です。\n今すぐダウンロードしますか？`,
            buttons: ['する', '後で'],
            defaultId: 0,
            cancelId: 1
        }).then((result) => {
            if (result.response === 0) {
                autoUpdater.downloadUpdate();
            }
        });
    });

    autoUpdater.on('update-downloaded', (info) => {
        dialog.showMessageBox(mainWindow, {
            type: 'info',
            title: 'ダウンロード完了',
            message: 'アップデートのダウンロードが完了しました。\n今すぐ再起動してインストールしますか？',
            buttons: ['再起動して更新', '後で'],
            defaultId: 0,
            cancelId: 1
        }).then((result) => {
            if (result.response === 0) {
                autoUpdater.quitAndInstall();
            }
        });
    });
}

function createWindow() {
    const settings = loadSettings();
    const savedState = settings && settings.windowState && typeof settings.windowState === 'object'
        ? settings.windowState
        : {};
    const windowState = {
        width: 1200,
        height: 800,
        x: undefined,
        y: undefined,
        isMaximized: false,
        ...savedState
    };

    if (!Number.isFinite(windowState.width) || windowState.width <= 0) {
        windowState.width = 1200;
    }
    if (!Number.isFinite(windowState.height) || windowState.height <= 0) {
        windowState.height = 800;
    }
    if (Number.isFinite(windowState.x) && Number.isFinite(windowState.y)) {
        const isOnDisplay = screen.getAllDisplays().some((display) =>
            windowState.x < display.bounds.x + display.bounds.width &&
            windowState.x + windowState.width > display.bounds.x &&
            windowState.y < display.bounds.y + display.bounds.height &&
            windowState.y + windowState.height > display.bounds.y
        );
        if (!isOnDisplay) {
            const area = screen.getPrimaryDisplay().workArea;
            windowState.x = area.x + Math.max(0, Math.floor((area.width - windowState.width) / 2));
            windowState.y = area.y + Math.max(0, Math.floor((area.height - windowState.height) / 2));
        }
    }

    mainWindow = new BrowserWindow({
        width: windowState.width,
        height: windowState.height,
        x: windowState.x,
        y: windowState.y,
        webPreferences: {
            // preload.js is in the same directory as main.js now
            preload: path.join(__dirname, 'preload.js'),
            contextIsolation: true,
            nodeIntegration: false
        },
        autoHideMenuBar: true
    });

    let bounds = { 
        x: windowState.x, y: windowState.y, width: windowState.width, height: windowState.height 
    };
    mainWindow.on('resize', () => {
        if (!mainWindow.isMaximized() && !mainWindow.isMinimized()) {
            bounds = correctBounds(mainWindow.getBounds(), mainWindow);
        }
    });
    mainWindow.on('move', () => {
        if (!mainWindow.isMaximized() && !mainWindow.isMinimized()) {
            bounds = correctBounds(mainWindow.getBounds(), mainWindow);
        }
    });
    mainWindow.on('close', () => {
        if (!mainWindow.isMaximized() && !mainWindow.isMinimized()) {
            bounds = correctBounds(mainWindow.getBounds(), mainWindow);
        }
        saveSettings({
            windowState: {
                ...bounds,
                isMaximized: mainWindow.isMaximized()
            }
        });
    });

    mainWindow.setBounds({ 
        x: windowState.x, y: windowState.y, width: windowState.width, height: windowState.height 
    });
    if (windowState.isMaximized) {
        mainWindow.maximize();
    }

    // index.html is also in the same directory (src)
    mainWindow.loadFile(path.join(__dirname, 'index.html'));

    // Remove menu
    mainWindow.setMenu(null);
}

function correctBounds(rect, win) {
    if (process.platform !== 'win32') {
        return rect;
    }

    const scale = screen.getDisplayMatching(rect).scaleFactor;
    if (!Number.isFinite(scale) || Number.isInteger(scale)) {
        return rect;
    }

    const expectedGetBounds = (win, rect) => {
        return screen.screenToDipRect(win, screen.dipToScreenRect(win, rect));
    };
    const r = rect.x + rect.width;
    const b = rect.y + rect.height;
    const matchX = (cx) => {
        return expectedGetBounds(win, { x: cx, y: rect.y, width: r - cx, height: rect.height }).x === rect.x;
    };
    const matchY = (cy) => {
        return expectedGetBounds(win, { x: rect.x, y: cy, width: rect.width, height: b - cy }).y === rect.y;
    };
    const x = matchX(rect.x) ? rect.x : (matchX(rect.x + 1) ? rect.x + 1 : rect.x);
    const y = matchY(rect.y) ? rect.y : (matchY(rect.y + 1) ? rect.y + 1 : rect.y);
    const matchR = (cr) => {
        const e = expectedGetBounds(win, { x: x, y: y, width: cr - x, height: b - y });
        return e.x + e.width === r;
    };
    const matchB = (cb) => {
        const e = expectedGetBounds(win, { x: x, y: y, width: r - x, height: cb - y });
        return e.y + e.height === b;
    };
    const nr = matchR(r) ? r : (matchR(r - 1) ? r - 1 : r);
    const nb = matchB(b) ? b : (matchB(b - 1) ? b - 1 : b);
    const w = Math.max(1, nr - x);
    const h = Math.max(1, nb - y);
    return { x: x, y: y, width: w, height: h };
}

app.on('ready', function () {
    // 2. プロトコルハンドラの設定 (より確実な方法に変更)
    protocol.handle('local-image', async (request) => {
        try {
            const urlObj = new URL(request.url);
            const filePath = decodeURIComponent(urlObj.searchParams.get('path'));
            // Use net.fetch to stream the file, avoiding blocking fs.readFileSync and high memory usage
            return net.fetch(url.pathToFileURL(filePath).toString());
        } catch (error) {
            console.error('Protocol Error:', error);
            return new Response('Error loading image', { status: 500 });
        }
    });

    createWindow();

    if (app.isPackaged) {
        setupAutoUpdater();
        autoUpdater.checkForUpdates();
    }

    app.on('activate', function () {
        if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
});

app.on('window-all-closed', function () {
    if (process.platform !== 'darwin') app.quit();
});

// IPC Handlers
ipcMain.handle('select-folder', async () => {
    const settings = loadSettings();
    const result = await dialog.showSaveDialog(mainWindow, {
        title: 'フォルダを選択',
        defaultPath: path.join(settings.lastFolder || app.getPath('pictures'), '表示したいフォルダを開き「このフォルダを選択」ボタンを押してください'),
        buttonLabel: 'このフォルダを選択',
        showOverwriteConfirmation: false, // 上書き確認を無効化
        filters: [
            { name: 'すべてのファイル', extensions: ['*'] }
        ]
    });

    if (!result.canceled && result.filePath) {
        // 保存ダイアログで指定されたパスの「親フォルダ」を取得
        const selectedPath = path.dirname(result.filePath);
        saveSettings({ lastFolder: selectedPath });
        return selectedPath;
    }
    return null;
});

ipcMain.handle('select-move-destination', async () => {
    const settings = loadSettings();
    const result = await dialog.showSaveDialog(mainWindow, {
        title: 'フォルダを選択',
        defaultPath: path.join(settings.lastMoveDir || settings.lastFolder || app.getPath('pictures'), '移動先のフォルダを開き「このフォルダへ移動」ボタンを押してください'),
        buttonLabel: 'このフォルダへ移動',
        showOverwriteConfirmation: false, // 上書き確認を無効化
        filters: [
            { name: 'すべてのファイル', extensions: ['*'] }
        ]
    });

    if (!result.canceled && result.filePath) {
        const selectedPath = path.dirname(result.filePath);
        saveSettings({ lastMoveDir: selectedPath });
        return selectedPath;
    }
    return null;
});

ipcMain.handle('get-last-folder', () => {
    const settings = loadSettings();
    return settings.lastFolder || null;
});

ipcMain.handle('get-master-labels', () => {
    const settings = loadSettings();
    const defaults = [
        { name: '人物', group: '基本' },
        { name: '風景', group: '基本' },
        { name: '一人', group: '人数' },
        { name: '複数', group: '人数' }
    ];

    if (!settings.masterLabels) return defaults;

    // Migration: if it's strings, convert to objects
    if (settings.masterLabels.length > 0 && typeof settings.masterLabels[0] === 'string') {
        return settings.masterLabels.map(name => {
            const def = defaults.find(d => d.name === name);
            return { name, group: def ? def.group : '未分類' };
        });
    }

    return settings.masterLabels;
});

ipcMain.handle('save-master-labels', (event, labels) => {
    // labels: [{ name, group }, ...]
    saveSettings({ masterLabels: labels });
    return { success: true };
});

ipcMain.handle('get-gemini-api-key', () => {
    const settings = loadSettings();
    return settings.geminiApiKey || '';
});

ipcMain.handle('save-gemini-api-key', (event, key) => {
    saveSettings({ geminiApiKey: key });
    return { success: true };
});

ipcMain.handle('get-gemini-model', () => {
    const settings = loadSettings();
    return settings.geminiModel || 'gemini-2.5-flash';
});

ipcMain.handle('save-gemini-model', (event, model) => {
    saveSettings({ geminiModel: model });
    return { success: true };
});

ipcMain.handle('get-ai-allow-new-labels', () => {
    const settings = loadSettings();
    return settings.aiAllowNewLabels !== false; // Default to true
});

ipcMain.handle('save-ai-allow-new-labels', (event, value) => {
    saveSettings({ aiAllowNewLabels: value });
    return { success: true };
});

ipcMain.handle('get-immediate-filter', () => {
    const settings = loadSettings();
    return settings.immediateFilter === true;
});

ipcMain.handle('save-immediate-filter', (event, enabled) => {
    saveSettings({ immediateFilter: enabled });
    return { success: true };
});

ipcMain.handle('get-immediate-label-save', () => {
    const settings = loadSettings();
    return settings.immediateLabelSave === true;
});

ipcMain.handle('save-immediate-label-save', (event, enabled) => {
    saveSettings({ immediateLabelSave: enabled });
    return { success: true };
});

ipcMain.handle('get-sort-settings', () => {
    const settings = loadSettings();
    return {
        type: settings.sortType || 'folder',
        order: settings.sortOrder || 'asc'
    };
});

ipcMain.handle('save-sort-settings', (event, { type, order }) => {
    saveSettings({ sortType: type, sortOrder: order });
    return { success: true };
});

ipcMain.handle('get-thumbnail-size', () => {
    const settings = loadSettings();
    return settings.thumbnailSize || 'small';
});

ipcMain.handle('save-thumbnail-size', (event, size) => {
    saveSettings({ thumbnailSize: size });
    return { success: true };
});

ipcMain.handle('get-rename-settings', () => {
    const settings = loadSettings();
    return settings.renameSettings || {
        prefix: '',
        separator: '_',
        date: false,
        time: false,
        seconds: false,
        labels: false,
        labelsAfter: false,
        sequence: false,
        autoSequence: false,
        digits: 2
    };
});

ipcMain.handle('save-rename-settings', (event, renameSettings) => {
    saveSettings({ renameSettings });
    return { success: true };
});

ipcMain.handle('get-split-settings', () => {
    const settings = loadSettings();
    return settings.splitSettings || { rows: 1, cols: 1 };
});

ipcMain.handle('save-split-settings', (event, splitSettings) => {
    saveSettings({ splitSettings });
    return { success: true };
});

ipcMain.handle('auto-label-image', async (event, { filePath, masterLabels }) => {
    try {
        const settings = loadSettings();
        const apiKey = settings.geminiApiKey;
        const modelName = settings.geminiModel || 'gemini-2.5-flash';
        const allowNew = settings.aiAllowNewLabels !== false;

        if (!apiKey) throw new Error('Gemini APIキーが設定されていません。管理画面の「AI設定」で設定してください。');

        const genAI = new GoogleGenerativeAI(apiKey);
        const model = genAI.getGenerativeModel({ model: modelName });

        const imageData = fs.readFileSync(filePath);
        const imageBase64 = imageData.toString('base64');

        const labelNames = masterLabels.map(l => l.name).join(', ');

        let prompt;
        if (allowNew) {
            prompt = `
                Analyze this image and suggest appropriate labels in Japanese.
                Select relevant ones from this predefined list if they apply: [${labelNames}].
                You can also add new descriptive labels if none of the above are sufficient.
                Return ONLY a comma-separated list of labels (e.g. "人物, 風景, 海").
                Do not include any other text.
            `;
        } else {
            prompt = `
                Analyze this image and select appropriate labels in Japanese ONLY from the following list: [${labelNames}].
                DO NOT create any new labels. If no labels apply, return an empty string.
                Return ONLY a comma-separated list of labels.
                Do not include any other text.
            `;
        }

        const result = await model.generateContent([
            prompt,
            {
                inlineData: {
                    data: imageBase64,
                    mimeType: "image/jpeg" // common format, works for most
                }
            }
        ]);

        const response = await result.response;
        const text = response.text();

        // Clean up response: split by comma, trim
        const suggestedLabels = text.split(/[,、\n]/).map(s => s.trim()).filter(s => s && s.length > 0);

        return { success: true, labels: suggestedLabels };
    } catch (error) {
        console.error('Gemini error:', error);
        return { success: false, error: error.message };
    }
});

ipcMain.handle('get-file-details', async (event, filePath) => {
    try {
        const stats = fs.statSync(filePath);
        return {
            size: stats.size,
            birthtime: stats.birthtime,
            mtime: stats.mtime
        };
    } catch (e) {
        console.error('Error getting file details:', e);
        return null;
    }
});

// Label Management
function getLabelFilePath(imagePath) {
    // Strategy: image.jpg -> image.jpg.json to avoid collisions
    return `${imagePath}.json`;
}

// Metadata Management
function getMetadataForFile(imagePath) {
    let order = 1000000;
    let prevName = null;
    let labels = [];
    let labelGroups = {}; // Map label -> group

    try {
        const jsonPath = getLabelFilePath(imagePath);
        if (fs.existsSync(jsonPath)) {
            const content = fs.readFileSync(jsonPath, 'utf-8');
            const data = JSON.parse(content);

            if (data.dispOrder !== undefined) order = data.dispOrder;
            if (data.prevName !== undefined) prevName = data.prevName;

            if (Array.isArray(data.labels)) {
                data.labels.forEach(l => {
                    if (l.labelName) {
                        labels.push(l.labelName);
                        if (l.groupName) {
                            labelGroups[l.labelName] = l.groupName;
                        }
                    }
                });
            }
        }
    } catch (e) { }
    return { order, labels, prevName, labelGroups };
}

function writeMetadataJson(filePath, newFileName, metaUpdates) {
    const jsonPath = getLabelFilePath(filePath);
    const jsonData = { fileName: newFileName };

    // metaUpdates: { order, prevName, labels, labelGroups }
    if (metaUpdates.order !== undefined && metaUpdates.order !== 1000000) {
        jsonData.dispOrder = metaUpdates.order;
    }
    if (metaUpdates.prevName) {
        jsonData.prevName = metaUpdates.prevName;
    }
    if (metaUpdates.labels && metaUpdates.labels.length > 0) {
        jsonData.labels = metaUpdates.labels.map(label => {
            const group = metaUpdates.labelGroups && metaUpdates.labelGroups[label];
            if (group) return { labelName: label, groupName: group };
            return { labelName: label };
        });
    }
    fs.writeFileSync(jsonPath, JSON.stringify(jsonData, null, 4), 'utf-8');
}

ipcMain.handle('save-file-labels', async (event, { filePath, labels }) => {
    try {
        const metadata = getMetadataForFile(filePath);
        const fileName = path.basename(filePath);

        // Access master labels to record groups
        const settings = loadSettings();
        const masterLabels = settings.masterLabels || [];
        const masterMap = new Map();

        // Normalize object/string structure
        if (masterLabels.length > 0) {
            if (typeof masterLabels[0] === 'string') {
                // old format, ignore groups or treat as default
            } else {
                masterLabels.forEach(l => masterMap.set(l.name, l.group));
            }
        }

        const newLabelGroups = {};
        labels.forEach(label => {
            const group = masterMap.get(label);
            if (group) newLabelGroups[label] = group;
        });

        writeMetadataJson(filePath, fileName, {
            order: metadata.order,
            prevName: metadata.prevName,
            labels: labels,
            labelGroups: newLabelGroups
        });

        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('save-file-order', async (event, { filePath, order }) => {
    try {
        const metadata = getMetadataForFile(filePath);
        const fileName = path.basename(filePath);

        writeMetadataJson(filePath, fileName, {
            order: order,
            prevName: metadata.prevName,
            labels: metadata.labels,
            labelGroups: metadata.labelGroups
        });
        return { success: true };
    } catch (e) {
        return { success: false, error: e.message };
    }
});

ipcMain.handle('rename-file', async (event, { filePath, newName, autoSequence, separator }) => {
    try {
        const dir = path.dirname(filePath);
        const ext = path.extname(filePath);
        const oldBaseName = path.basename(filePath);
        let finalNewName = newName;
        let newPath = path.join(dir, finalNewName + ext);

        if (fs.existsSync(newPath)) {
            if (autoSequence) {
                let counter = 1;
                while (fs.existsSync(newPath)) {
                    finalNewName = `${newName}${separator}${String(counter).padStart(2, '0')}`;
                    newPath = path.join(dir, finalNewName + ext);
                    counter++;
                    if (counter > 999) break; // Safety break
                }
            } else {
                return { success: false, error: 'ファイル名が既に存在します。' };
            }
        }

        const metadata = getMetadataForFile(filePath);
        const oldLabelPath = getLabelFilePath(filePath);

        // Rename image
        fs.renameSync(filePath, newPath);

        const newLabelPath = getLabelFilePath(newPath);

        // Rename and update label file
        writeMetadataJson(newPath, finalNewName + ext, {
            order: metadata.order,
            prevName: oldBaseName,
            labels: metadata.labels,
            labelGroups: metadata.labelGroups
        });

        if (fs.existsSync(oldLabelPath) && oldLabelPath !== newLabelPath) {
            fs.unlinkSync(oldLabelPath);
        }

        return { success: true, newPath };
    } catch (e) {
        console.error('Rename error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('split-image', async (event, { filePath, rows, cols }) => {
    try {
        const dir = path.dirname(filePath);
        const originalBase = path.basename(filePath);
        const ext = path.extname(filePath);
        const nameWithoutExt = path.basename(filePath, ext);

        const img = nativeImage.createFromPath(filePath);
        const { width, height } = img.getSize();

        if (width === 0 || height === 0) {
            throw new Error('画像の読み込みに失敗しました。');
        }

        const tileWidth = Math.floor(width / cols);
        const tileHeight = Math.floor(height / rows);

        const results = [];

        for (let r = 0; r < rows; r++) {
            for (let c = 0; c < cols; c++) {
                const rect = {
                    x: c * tileWidth,
                    y: r * tileHeight,
                    width: tileWidth,
                    height: tileHeight
                };

                // Adjust the last tiles to cover the remaining pixels
                if (c === cols - 1) rect.width = width - rect.x;
                if (r === rows - 1) rect.height = height - rect.y;

                const tileImg = img.crop(rect);
                const seq = r * cols + c + 1;
                const seqStr = String(seq).padStart(2, '0');
                const newBaseName = `${nameWithoutExt}_${seqStr}`;
                const newFileName = newBaseName + ext;
                const newPath = path.join(dir, newFileName);

                let buffer;
                if (ext.toLowerCase() === '.png') {
                    buffer = tileImg.toPNG();
                } else {
                    buffer = tileImg.toJPEG(95);
                }

                fs.writeFileSync(newPath, buffer);

                writeMetadataJson(newPath, newFileName, {
                    prevName: originalBase
                });

                results.push(newPath);
            }
        }

        return { success: true, count: results.length };
    } catch (e) {
        console.error('Split error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('resize-image', async (event, { filePath, width, height }) => {
    try {
        const dir = path.dirname(filePath);
        const originalBase = path.basename(filePath);
        const ext = path.extname(filePath);
        const nameWithoutExt = path.basename(filePath, ext);

        const img = nativeImage.createFromPath(filePath);
        if (img.isEmpty()) {
            throw new Error('画像の読み込みに失敗しました。');
        }

        const resized = img.resize({ width, height });
        const newFileName = `${nameWithoutExt}_${width}x${height}${ext}`;
        const newPath = path.join(dir, newFileName);

        let buffer;
        if (ext.toLowerCase() === '.png') {
            buffer = resized.toPNG();
        } else {
            buffer = resized.toJPEG(95);
        }

        fs.writeFileSync(newPath, buffer);

        writeMetadataJson(newPath, newFileName, {
            prevName: originalBase
        });

        return { success: true, newPath };
    } catch (e) {
        console.error('Resize error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('select-watermark-file', async () => {
    const result = await dialog.showOpenDialog(mainWindow, {
        title: 'ウォーターマーク画像を選択',
        properties: ['openFile'],
        filters: [
            { name: '画像ファイル', extensions: ['jpg', 'jpeg', 'png', 'webp', 'bmp'] }
        ]
    });
    if (!result.canceled && result.filePaths.length > 0) {
        return result.filePaths[0];
    }
    return null;
});

ipcMain.handle('get-watermark-settings', async () => {
    const settings = loadSettings();
    return {
        path: settings.watermarkPath || '',
        opacity: settings.watermarkOpacity !== undefined ? settings.watermarkOpacity : 50,
        position: settings.watermarkPosition || 'bottom-right',
        size: settings.watermarkSize || '0.5'
    };
});

ipcMain.handle('save-watermark-settings', async (event, { path, opacity, position, size }) => {
    saveSettings({
        watermarkPath: path,
        watermarkOpacity: opacity,
        watermarkPosition: position,
        watermarkSize: size
    });
    return { success: true };
});

ipcMain.handle('save-watermarked-image', async (event, { filePath, imageDataUrl }) => {
    try {
        const dir = path.dirname(filePath);
        const originalBase = path.basename(filePath);
        const ext = path.extname(filePath);
        const nameWithoutExt = path.basename(filePath, ext);

        const newFileName = `${nameWithoutExt}_marked${ext}`;
        const newPath = path.join(dir, newFileName);

        const base64Data = imageDataUrl.replace(/^data:image\/\w+;base64,/, "");
        const buffer = Buffer.from(base64Data, 'base64');

        fs.writeFileSync(newPath, buffer);

        writeMetadataJson(newPath, newFileName, {
            prevName: originalBase
        });

        return { success: true, newPath };
    } catch (e) {
        console.error('Watermark save error:', e);
        return { success: false, error: e.message };
    }
});

ipcMain.handle('move-file', async (event, { srcPath, destDir }) => {
    try {
        if (!fs.existsSync(destDir)) {
            return { success: false, error: '移動先フォルダが存在しません。' };
        }

        const fileName = path.basename(srcPath);
        const destPath = path.join(destDir, fileName);

        // Move the image
        fs.renameSync(srcPath, destPath);

        // Move label file if exists
        const srcLabel = getLabelFilePath(srcPath);
        if (fs.existsSync(srcLabel)) {
            const destLabel = getLabelFilePath(destPath);
            fs.renameSync(srcLabel, destLabel);
        }

        return { success: true };
    } catch (e) {
        console.error('Failed to move file:', e);
        return { success: false, error: e.message };
    }
});

// Update get-images to return labels
ipcMain.handle('get-images', async (event, folderPath) => {
    if (!folderPath) return [];

    const images = []; // Array of { path, labels }
    const extensions = ['.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.svg'];

    function walkSync(dir) {
        let files;
        try {
            files = fs.readdirSync(dir);
        } catch (e) {
            console.warn(`Skip directory (Access Denied): ${dir}`);
            return;
        }

        files.forEach(file => {
            const filePath = path.join(dir, file);
            try {
                const stat = fs.statSync(filePath);
                if (stat.isDirectory()) {
                    walkSync(filePath);
                } else {
                    const ext = path.extname(file).toLowerCase();
                    if (extensions.includes(ext)) {
                        const metadata = getMetadataForFile(filePath);
                        images.push({
                            path: filePath,
                            labels: metadata.labels,
                            labelGroups: metadata.labelGroups, // Return label->group map
                            order: metadata.order,
                            mtime: stat.mtimeMs
                        });
                    }
                }
            } catch (e) {
                // Skip file errors
            }
        });
    }

    try {
        walkSync(folderPath);
    } catch (e) {
        console.error('Error walking directory:', e);
    }

    return images;
});

ipcMain.handle('get-panel-states', async () => {
    const settings = loadSettings();
    return settings.panelStates || {};
});

ipcMain.handle('save-panel-states', async (event, states) => {
    saveSettings({ panelStates: states });
    return { success: true };
});

ipcMain.handle('get-ftp-settings', () => {
    const settings = loadSettings();
    return settings.ftpSettings || {
        host: '',
        user: '',
        pass: '',
        path: '',
        conflictAction: 'overwrite'
    };
});

ipcMain.handle('save-ftp-settings', (event, ftpSettings) => {
    saveSettings({ ftpSettings });
    return { success: true };
});

ipcMain.handle('upload-to-ftp', async (event, { filePath, ftpSettings }) => {
    const client = new ftp.Client();
    try {
        await client.access({
            host: ftpSettings.host ? ftpSettings.host.trim() : '',
            user: ftpSettings.user ? ftpSettings.user.trim() : '',
            password: ftpSettings.pass ? ftpSettings.pass.trim() : '',
            secure: false
        });

        const remoteDir = ftpSettings.path || "/";
        await client.ensureDir(remoteDir);

        const fileName = path.basename(filePath);
        let remoteFilePath = `${remoteDir}/${fileName}`.replace(/\/+/g, '/');

        // Check if file exists when conflictAction is 'skip' or 'confirm'
        if (ftpSettings.conflictAction !== 'overwrite') {
            const list = await client.list(remoteDir);
            const exists = list.some(item => item.name === fileName);
            if (exists) {
                if (ftpSettings.conflictAction === 'skip') {
                    client.close();
                    return { success: true, skipped: true };
                } else if (ftpSettings.conflictAction === 'confirm') {
                    client.close();
                    return { success: true, needsConfirmation: true };
                }
            }
        }

        // Upload image
        await client.uploadFrom(filePath, remoteFilePath);

        // Upload label file if exists
        const labelPath = getLabelFilePath(filePath);
        if (fs.existsSync(labelPath)) {
            const labelFileName = path.basename(labelPath);
            const remoteLabelPath = `${remoteDir}/${labelFileName}`.replace(/\/+/g, '/');
            await client.uploadFrom(labelPath, remoteLabelPath);
        }

        client.close();
        return { success: true };

    } catch (err) {
        client.close();
        console.error("FTP Upload Error:", err);
        return { success: false, error: err.message };
    }
});
