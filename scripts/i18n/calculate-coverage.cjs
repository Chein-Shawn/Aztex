// scripts/i18n/calculate-coverage.cjs
const fs = require('node:fs');
const path = require('node:path');

const translationsDir = path.join(__dirname, '../../translations');
const configFile = path.join(translationsDir, 'locales.config.json');

function loadExistingConfig() {
	if (fs.existsSync(configFile)) {
		return JSON.parse(fs.readFileSync(configFile, 'utf8'));
	}
	return { languages: [] };
}

function calculateCoverage() {
	const englishPath = path.join(translationsDir, 'locales/en.json');

	if (!fs.existsSync(englishPath)) {
		console.error('English translation file not found');
		return;
	}

	const englishData = JSON.parse(fs.readFileSync(englishPath, 'utf8'));
	const read = (name) => {
		const file = path.join(translationsDir, 'locales', name);
		return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
	};
	// Text that Aztex added lives in its own files, on top of the shared ones.
	const added = { 'zh-Hant': read('lab-zh-Hant.json'), zh: read('lab-zh-Hans.json') };
	const keys = [
		...new Set([...Object.keys(englishData), ...Object.keys(added['zh-Hant'])]),
	];
	const totalKeys = keys.length;

	const existingConfig = loadExistingConfig();
	const languages = [];

	for (const lang of existingConfig.languages) {
		const filePath = path.join(translationsDir, lang.filePath);

		if (!fs.existsSync(filePath)) {
			console.warn(
				`Warning: ${lang.filePath} not found, skipping ${lang.name}`,
			);
			continue;
		}

		const data = {
			...JSON.parse(fs.readFileSync(filePath, 'utf8')),
			...added[lang.code],
		};
		// Chinese has one plural form, and a name may be the same in both languages.
		const chinese = lang.code.startsWith('zh');
		const needed = chinese
			? keys.filter((key) => !/_(zero|one|two|few|many)$/.test(key))
			: keys;

		const translatedKeys = needed.filter((key) =>
			chinese ? data[key] : data[key] && data[key] !== englishData[key],
		).length;

		const coverage =
			lang.code === 'en' ? 100 : Math.floor((translatedKeys / needed.length) * 100);

		languages.push({
			code: lang.code,
			name: lang.name,
			nativeName: lang.nativeName,
			direction: lang.direction,
			coverage,
			totalKeys: needed.length,
			translatedKeys: lang.code === 'en' ? needed.length : translatedKeys,
			filePath: lang.filePath,
		});
	}

	const config = {
		_meta: {
			lastUpdated: new Date().toISOString(),
			totalKeys,
		},
		languages: languages.sort((a, b) => b.coverage - a.coverage),
	};

	fs.writeFileSync(configFile, JSON.stringify(config, null, 2));
	console.log(
		`✅ Language coverage calculated for ${languages.length} languages`,
	);
	languages.forEach((lang) => {
		console.log(`   ${lang.name} (${lang.code}): ${lang.coverage}%`);
	});
}

if (require.main === module) {
	calculateCoverage();
}

module.exports = { calculateCoverage };
