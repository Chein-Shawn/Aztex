#!/usr/bin/env python3
"""Writes lab-zh-Hans.json: Simplified Chinese for text that zh-CN.json lacks, converted
from the Traditional Chinese files. Needs macOS (its text converter does the characters)."""
import json, re, subprocess, tempfile
from pathlib import Path

folder = Path(__file__).resolve().parents[2] / 'translations/locales'
read = lambda name: json.loads((folder / name).read_text())
english, simplified = read('en.json'), read('zh-CN.json')
traditional = {**read('zh-Hant.json'), **read('lab-zh-Hant.json')}
missing = {key: text for key, text in traditional.items()
           if text and (not simplified.get(key) or simplified[key] == english.get(key))}
# Words that differ, not only characters. Longer ones first.
WORDS = {'擴充套件': '扩展', '擴充功能': '扩展', '擴充': '扩展', '電子郵件': '电子邮件', '重新整理': '刷新', '剪貼簿': '剪贴板', '解析度': '分辨率', '儲存庫': '仓库', '資料夾': '文件夹',
         '瀏覽器': '浏览器', '伺服器': '服务器', '使用者': '用户', '記憶體': '内存', '網路': '网络', '檔案': '文件', '主檔': '主文件', '原始檔': '源文件',
         '原始碼': '源代码', '滑鼠': '鼠标', '登入': '登录', '登出': '退出登录', '連結': '链接', '設定': '设置', '預設': '默认', '範本': '模板',
         '螢幕': '屏幕', '支援': '支持', '資訊': '信息', '視窗': '窗口', '儲存': '保存', '搜尋': '搜索', '貼上': '粘贴', '裝置': '设备',
         '字型': '字体', '訊息': '消息', '游標': '光标', '帳號': '账号', '帳戶': '账户', '專案': '项目', '欄位': '字段', '套件': '宏包',
         '品質': '质量', '即時': '实时', '透過': '通过', '程式碼': '代码', '程式': '程序', '軟體': '软件', '資料': '数据', '圖示': '图标', '共編': '协同编辑',
         '巨集': '宏', '建立': '创建', '載入': '加载', '匯入': '导入', '匯出': '导出', '分頁': '标签页', '快取': '缓存'}
pattern = re.compile('|'.join(sorted(map(re.escape, WORDS), key=len, reverse=True)))
texts = [pattern.sub(lambda match: WORDS[match[0]], text) for text in missing.values()]
script = ('ObjC.import("Foundation");function run(a){const d=$.NSString.stringWithContentsOfFileEncodingError(a[0],4,null);'
          'return JSON.stringify(JSON.parse(ObjC.unwrap(d)).map(s=>ObjC.unwrap($(s).stringByApplyingTransformReverse("Hant-Hans",false))))}')
with tempfile.NamedTemporaryFile('w', suffix='.json') as file:
    json.dump(texts, file, ensure_ascii=False); file.flush()
    result = json.loads(subprocess.run(['osascript', '-l', 'JavaScript', '-e', script, file.name], capture_output=True, text=True, check=True).stdout)
out = dict(sorted(zip(missing, result)))
(folder / 'lab-zh-Hans.json').write_text(json.dumps(out, ensure_ascii=False, indent=2) + '\n')
print(len(out), 'written')
