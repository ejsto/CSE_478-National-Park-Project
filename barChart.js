async function createParkBarChart(chartElement, options = {}) {
const barChartContainer = d3.select(chartElement).html('')
.classed('park-bar-chart', true);
// Create the park and year dropdowns.
const filterControls = barChartContainer.append('div')
.attr('class', 'bar-controls');
function createDropdown(label, name) {
return filterControls.append('label')
.text(label + ' ')
.append('select')
.attr('aria-label', name)
.property('disabled', true);
}
const parkDropdown = createDropdown('Park', 'National park');
const firstYearDropdown = createDropdown('From', 'Start year');
const lastYearDropdown = createDropdown('To', 'End year');
const yearStepDropdown = createDropdown('Compare', 'Year interval');
yearStepDropdown.selectAll('option')
.data([1, 5, 10])
.join('option')
.attr('value', d => d)
.text(d => d === 1 ? 'Every year' : `Every ${d} years`);
yearStepDropdown.property('value', 5);
const chartCaption = barChartContainer.append('p')
.attr('class', 'bar-summary')
.attr('aria-live', 'polite')
.text('Loading data…');
// Use different fills so the two measurements are easy to tell apart.
const metricLegend = barChartContainer.append('div')
.attr('class', 'bar-legend');
metricLegend.append('span')
.attr('class', 'legend-hours')
.text('Recreation hours (visitor-hours)');
metricLegend.append('span')
.attr('class', 'legend-visits')
.text('Recreation visits (entries)');
const chartSvg = barChartContainer.append('div')
.attr('class', 'bar-scroll')
.append('svg')
.attr('role', 'group')
.attr('aria-label', 'Recreation hours and visits by year');
const parkTooltip = barChartContainer.append('div')
.attr('class', 'bar-tooltip')
.attr('role', 'tooltip')
.property('hidden', true);
const dataNote = barChartContainer.append('p')
.attr('class', 'bar-note');
let parks;
let annualVisits;
try {
const sharedRows = options.parkRows && options.visitRows;
const [parkRows, visitRows] = sharedRows
  ? [options.parkRows, options.visitRows]
  : await Promise.all([
      d3.csv(`${options.dataPath || './data'}/parks.csv`),
      d3.csv(`${options.dataPath || './data'}/visitation_annual.csv`)
    ]);
parks = parkRows.slice();
annualVisits = visitRows.map(d => ({
  park_id: d.park_id, year: Number(d.year),
  visits: Number(d.recreation_visits), hours: Number(d.recreation_hours),
  months: Number(d.months_reported)
}));
if (parks.length === 0 || annualVisits.length === 0) {
throw new Error('No records found.');
}
} catch (error) {
chartCaption.text(`Could not load the data. Open index.html with Live Server and check the CSV paths. ${error.message}`);
throw error;
}
// Sort the dropdown alphabetically and look up records by park and year.
parks.sort((a, b) => d3.ascending(a.park_name, b.park_name));
const parkNameById = new Map(parks.map(d => [d.park_id, d.park_name]));
const visitsByParkYear = new Map(annualVisits.map(d => [`${d.park_id}-${d.year}`, d]));
const years = [...new Set(annualVisits.map(d => d.year))].sort(d3.ascending);
parkDropdown.selectAll('option')
.data(parks)
.join('option')
.attr('value', d => d.park_id)
.text(d => d.park_name);
parkDropdown.property('value', parkNameById.has(options.parkId) ? options.parkId : 'grca');
for (const select of [firstYearDropdown, lastYearDropdown]) {
select.selectAll('option')
.data(years)
.join('option')
.attr('value', d => d)
.text(d => d);
}
firstYearDropdown.property('value', 2000);
lastYearDropdown.property('value', years.at(-1));
for (const select of [parkDropdown, firstYearDropdown, lastYearDropdown, yearStepDropdown]) {
select.property('disabled', false);
}
let focusYear = Number(options.year);
const formatCount = d3.format(',');
// Give each chart its own stripe pattern so multiple charts can share a page.
const visitPatternId = `visit-hatch-${Math.random().toString(36).slice(2)}`;
chartSvg.append('defs')
.append('pattern')
.attr('id', visitPatternId)
.attr('patternUnits', 'userSpaceOnUse')
.attr('width', 6)
.attr('height', 6)
.append('path')
.attr('d', 'M-1,1 l2,-2 M0,6 l6,-6 M5,7 l2,-2')
.attr('stroke', '#276142')
.attr('stroke-width', 1.5);
// Redraw the chart when a dropdown changes.
function updateChart() {
const park = parkDropdown.property('value');
const start = Number(firstYearDropdown.property('value'));
const end = Number(lastYearDropdown.property('value'));
const interval = Number(yearStepDropdown.property('value'));
parkTooltip.property('hidden', true);
chartSvg.selectAll('.plot').remove();
if (start > end) {
chartCaption.text('Choose a start year that is earlier than or equal to the end year.');
chartSvg.attr('height', 0);
dataNote.text('');
return;
}
const comparisonYears = d3.range(start, end + 1, interval);
const selectedParkRecords = [];
const yearsWithoutData = [];
for (const year of comparisonYears) {
const record = visitsByParkYear.get(`${park}-${year}`);
if (record) {
selectedParkRecords.push(record);
} else {
yearsWithoutData.push(year);
}
}
chartCaption.text(`${parkNameById.get(park)} · ${start}–${end} · ${selectedParkRecords.length} of ${comparisonYears.length} selected years have records. Hover or focus on a bar for its exact value.`);
let dataNoteText = 'Visits and visitor-hours have different units: the bars are not stacked or added. Hours ÷ visits gives average recreation hours per visit.';
if (selectedParkRecords.some(d => d.months < 12)) {
dataNoteText += ' * Fewer than 12 monthly records are available for this park-year.';
}
if (yearsWithoutData.length > 0) {
dataNoteText += ' “No data” means no annual record, not zero visits.';
}
dataNote.text(dataNoteText);
const width = Math.max(660, barChartContainer.node().clientWidth, comparisonYears.length * 60 + 110);
const height = 430;
const margin = { top: 42, right: 24, bottom: 60, left: 78 };
chartSvg.attr('width', width)
.attr('height', height)
.attr('viewBox', `0 0 ${width} ${height}`);
chartSvg.selectAll('title')
.data([null])
.join('title')
.text(`${parkNameById.get(park)}: recreation visits and recreation hours, ${start}–${end}`);
const chartArea = chartSvg.append('g')
.attr('class', 'plot');
// The first scale positions years; the second places two bars in each year.
const yearPosition = d3.scaleBand()
.domain(comparisonYears)
.range([margin.left, width - margin.right])
.padding(.28);
const barOffset = d3.scaleBand()
.domain(['hours', 'visits'])
.range([0, yearPosition.bandwidth()])
.padding(.12);
const countHeight = d3.scaleLinear()
.domain([0, d3.max(selectedParkRecords, d => Math.max(d.hours, d.visits)) || 1])
.nice()
.range([height - margin.bottom, margin.top]);
// Draw the grid, axes and axis labels.
chartArea.append('g')
.attr('class', 'grid')
.attr('transform', `translate(${margin.left},0)`)
.call(d3.axisLeft(countHeight).ticks(6).tickSize(-(width - margin.left - margin.right)).tickFormat(''))
.call(g => g.select('.domain').remove());
chartArea.append('g')
.attr('class', 'y-axis')
.attr('transform', `translate(${margin.left},0)`)
.call(d3.axisLeft(countHeight).ticks(6).tickFormat(d => d === 0 ? '0' : d3.format('~s')(d)).tickSizeOuter(0));
chartArea.append('g')
.attr('class', 'x-axis')
.attr('transform', `translate(0,${countHeight(0)})`)
.call(d3.axisBottom(yearPosition).tickSizeOuter(0).tickFormat(function(year) {
const record = visitsByParkYear.get(`${park}-${year}`);
if (record && record.months < 12) {
return year + '*';
}
return year;
}));
chartArea.append('text')
.attr('class', 'axis-label')
.attr('x', margin.left)
.attr('y', 20)
.text('Annual total · visits / visitor-hours');
chartArea.append('text')
.attr('class', 'axis-label')
.attr('x', (margin.left + width - margin.right) / 2)
.attr('y', height - 15)
.attr('text-anchor', 'middle')
.text('Year');
// Missing observations get a label instead of a zero-height bar.
chartArea.selectAll('.missing')
.data(yearsWithoutData)
.join('text')
.attr('class', 'missing')
.attr('x', year => yearPosition(year) + yearPosition.bandwidth() / 2)
.attr('y', countHeight(0) - 10)
.attr('text-anchor', 'middle')
.text('No data');
// Draw the hours bar and visits bar next to each other.
const comparisonBars = chartArea.selectAll('.year-group')
.data(selectedParkRecords)
.join('g')
.attr('class', d => `year-group${d.year === focusYear ? ' bar-focus-year' : ''}`)
.attr('transform', d => `translate(${yearPosition(d.year)},0)`)
.selectAll('rect')
.data(function(d) {
return [
{ ...d, metric: 'hours', value: d.hours },
{ ...d, metric: 'visits', value: d.visits }
];
})
.join('rect')
.attr('class', d => `comparison-bar ${d.metric}-bar`)
.attr('x', d => barOffset(d.metric))
.attr('y', d => countHeight(d.value))
.attr('width', barOffset.bandwidth())
.attr('height', d => countHeight(0) - countHeight(d.value))
.attr('fill', d => d.metric === 'hours' ? '#e2eade' : `url(#${visitPatternId})`)
.attr('tabindex', 0)
.attr('role', 'img')
.attr('aria-label', d => `${parkNameById.get(park)}, ${d.year}, ${formatCount(d.value)} ${d.metric === 'hours' ? 'recreation visitor-hours' : 'recreation visits'}`);
// Show exact values when a bar is hovered or reached with the keyboard.
function show(event, d) {
let hoursPerVisit = 'Average hours unavailable (zero visits)';
if (d.visits > 0) {
hoursPerVisit = `${d3.format('.2f')(d.hours / d.visits)} hours per recreation visit`;
}
parkTooltip.text(`${parkNameById.get(park)} · ${d.year}\n${formatCount(d.hours)} recreation visitor-hours\n${formatCount(d.visits)} recreation visits\n${hoursPerVisit}\n${d.months} monthly records available`)
.property('hidden', false);
const barBounds = event.currentTarget.getBoundingClientRect();
parkTooltip.style('left', `${Math.max(8, Math.min((event.clientX || barBounds.left) + 12, window.innerWidth - parkTooltip.node().offsetWidth - 8))}px`)
.style('top', `${Math.max(8, Math.min((event.clientY || barBounds.top) + 12, window.innerHeight - parkTooltip.node().offsetHeight - 8))}px`);
}
comparisonBars.on('pointerenter pointermove focus', show)
.on('pointerleave blur', () => parkTooltip.property('hidden', true))
.on('keydown', function(event) {
if (event.key === 'Escape') {
parkTooltip.property('hidden', true);
}
});
}
for (const select of [parkDropdown, firstYearDropdown, lastYearDropdown, yearStepDropdown]) {
select.on('change', () => {
updateChart();
if (select === parkDropdown) options.onParkChange?.(parkDropdown.property('value'));
});
}
const chartResizeObserver = new ResizeObserver(updateChart);
chartResizeObserver.observe(barChartContainer.node());
updateChart();
// These methods let the other group members connect their charts to this one.
return {
setPark(id) {
if (parkNameById.has(id) && parkDropdown.property('value') !== id) {
parkDropdown.property('value', id);
updateChart();
}
},
setHighlightedYear(year) {
focusYear = Number(year);
chartSvg.selectAll('.year-group').classed('bar-focus-year', d => d.year === focusYear);
},
setYear(year) {
if (years.includes(Number(year))) {
firstYearDropdown.property('value', year);
lastYearDropdown.property('value', year);
updateChart();
}
},
destroy() {
chartResizeObserver.disconnect();
barChartContainer.html('');
}
};
}
window.createParkBarChart = createParkBarChart;
