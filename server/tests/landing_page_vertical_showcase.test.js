import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

describe('Landing Page Multi-Industry Showcase & Hardware Audit', () => {
  it('StandeePreview.jsx includes interactive switching for restaurant, hotel, and cinema', () => {
    const standeeFilePath = path.join(process.cwd(), 'src', 'components', 'Landing', 'components', 'StandeePreview.jsx');
    assert.ok(fs.existsSync(standeeFilePath), 'StandeePreview.jsx must exist');
    const content = fs.readFileSync(standeeFilePath, 'utf8');

    assert.ok(content.includes('HARDWARE_DATA'), 'Must contain HARDWARE_DATA object');
    assert.ok(content.includes('restaurant:'), 'Must configure restaurant vertical');
    assert.ok(content.includes('hotel:'), 'Must configure hotel vertical');
    assert.ok(content.includes('cinema:'), 'Must configure cinema vertical');
    assert.ok(content.includes('tq-segmented'), 'Must include segmented vertical tab strip');
    assert.ok(content.includes('KOT #104'), 'Must include restaurant thermal receipt');
    assert.ok(content.includes('ROOM SERVICE'), 'Must include hotel room service ticket');
    assert.ok(content.includes('SEAT #3054'), 'Must include cinema concession runner slip');
  });

  it('Features.jsx supports unified restaurant, hotel, and cinema preview switching', () => {
    const featuresFilePath = path.join(process.cwd(), 'src', 'components', 'Landing', 'components', 'Features.jsx');
    assert.ok(fs.existsSync(featuresFilePath), 'Features.jsx must exist');
    const content = fs.readFileSync(featuresFilePath, 'utf8');

    assert.ok(content.includes('VENUE_PREVIEWS'), 'Must contain VENUE_PREVIEWS object');
    assert.ok(content.includes('onSelectIndustry'), 'Must accept onSelectIndustry callback');
    assert.ok(content.includes('restaurant:'), 'Must showcase restaurant dining');
    assert.ok(content.includes('hotel:'), 'Must showcase hotel room service');
    assert.ok(content.includes('cinema:'), 'Must showcase cinema seat concession delivery');
  });

  it('LandingPage.jsx wires selectedIndustry to Features, StandeePreview, Pricing, and Comparison', () => {
    const landingFilePath = path.join(process.cwd(), 'src', 'components', 'Landing', 'LandingPage.jsx');
    assert.ok(fs.existsSync(landingFilePath), 'LandingPage.jsx must exist');
    const content = fs.readFileSync(landingFilePath, 'utf8');

    assert.ok(content.includes('<Features'), 'Features must be rendered');
    assert.ok(content.includes('<StandeePreview'), 'StandeePreview must be rendered');
    assert.ok(content.includes('<Pricing'), 'Pricing must be rendered');
    assert.ok(content.includes('<Comparison'), 'Comparison must be rendered');
    assert.ok(content.includes('selectedIndustry={selectedIndustry}'), 'Must pass selectedIndustry state');
    assert.ok(content.includes('onSelectIndustry={setSelectedIndustry}'), 'Must pass onSelectIndustry handler');
  });
});
