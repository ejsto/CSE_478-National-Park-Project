Promise.all([
    d3.csv("data/parks.csv"),
    d3.csv("data/visitation_annual.csv", d3.autoType)
]).then(([parks, annualData]) => {

    //data prep
    const parkNames = new Map(
        parks.map(d => [d.park_id, d.park_name])
    );

    const lineData = annualData
        .filter(d => parkNames.has(d.park_id))
        .map(d => ({
            park_id: d.park_id,
            park_name: parkNames.get(d.park_id),
            year: d.year,
            visits: d.recreation_visits,
            months_reported: d.months_reported
        }))
        .filter(d =>
            Number.isFinite(d.year) &&
            Number.isFinite(d.visits) &&
            d.months_reported === 12
        );

    const availableParks = parks
        .filter(p => lineData.some(d => d.park_id === p.park_id))
        .sort((a, b) => d3.ascending(a.park_name, b.park_name));

    const minYear = d3.min(lineData, d => d.year);
    const maxYear = d3.max(lineData, d => d.year);

    //default parks
    let selectedParks = ["yell", "yose", "grca"]
        .filter(id => availableParks.some(p => p.park_id === id));

    let hiddenParks = new Set();

    let startYear = minYear;
    let endYear = maxYear;

    //chart dimensions
    const margin = {
        top: 25,
        right: 35,
        bottom: 60,
        left: 85
    };

    const width = 1050 - margin.left - margin.right;
    const height = 420 - margin.top - margin.bottom;

    const container = d3.select("#line-chart");

    const svg = container
        .append("svg")
        .attr("viewBox", "0 0 1050 420")
        .attr("width", "100%");

    const chart = svg.append("g")
        .attr("transform",
            `translate(${margin.left},${margin.top})`
        );

    // scales
    const x = d3.scaleLinear()
        .range([0, width]);

    const y = d3.scaleLinear()
        .range([height, 0]);

    const color = d3.scaleOrdinal()
        .domain(availableParks.map(d => d.park_id))
        .range(d3.schemeTableau10);

    //axes and chart labels
    const xAxis = chart.append("g")
        .attr("transform", `translate(0,${height})`);

    const yAxis = chart.append("g");

    const gridlines = chart.append("g")
        .attr("class", "gridlines");

    const lineLayer = chart.append("g");

    const pointLayer = chart.append("g");

    chart.append("text")
        .attr("class", "axis-label")
        .attr("x", width / 2)
        .attr("y", height + 45)
        .attr("text-anchor", "middle")
        .text("Year");

    chart.append("text")
        .attr("class", "axis-label")
        .attr("transform", "rotate(-90)")
        .attr("x", -height / 2)
        .attr("y", -65)
        .attr("text-anchor", "middle")
        .text("Annual Recreation Visits");

    //Tooltip
    const tooltip = d3.select("body")
        .append("div")
        .attr("class", "visitation-tooltip");

    //interactives
    const controls = d3.select("#line-chart-controls");

    const parkControls = controls.append("div")
        .attr("class", "control-row");

    parkControls.append("label")
        .text("Add a national park: ");

    const parkDropdown = parkControls.append("select");

    parkDropdown.append("option")
        .attr("value", "")
        .text("Select a park");

    parkDropdown.selectAll("option.park-option")
        .data(availableParks)
        .join("option")
        .attr("class", "park-option")
        .attr("value", d => d.park_id)
        .text(d => d.park_name);

    parkControls.append("button")
        .text("Add Park")
        .on("click", () => {

            const parkId = parkDropdown.property("value");

            if (parkId && !selectedParks.includes(parkId)) {
                selectedParks.push(parkId);
                updateChart();
            }

            parkDropdown.property("value", "");
        });

    parkControls.append("button")
        .text("Reset")
        .on("click", () => {

            selectedParks = ["yell", "yose", "grca"]
                .filter(id => availableParks.some(p => p.park_id === id));

            hiddenParks.clear();

            startYear = minYear;
            endYear = maxYear;

            startInput.property("value", startYear);
            endInput.property("value", endYear);

            updateChart();
        });

    //year range controls
    const yearControls = controls.append("div")
        .attr("class", "control-row");

    yearControls.append("label")
        .text("Start year: ");

    const startInput = yearControls.append("select");

    startInput.selectAll("option")
        .data(d3.range(minYear, maxYear + 1))
        .join("option")
        .attr("value", d => d)
        .text(d => d);

    startInput.property("value", startYear);

    yearControls.append("label")
        .text("End year: ");

    const endInput = yearControls.append("select");

    endInput.selectAll("option")
        .data(d3.range(minYear, maxYear + 1))
        .join("option")
        .attr("value", d => d)
        .text(d => d);

    endInput.property("value", endYear);

    startInput.on("change", function () {

        startYear = +this.value;

        if (startYear > endYear) {
            endYear = startYear;
            endInput.property("value", endYear);
        }

        updateChart();
    });

    endInput.on("change", function () {

        endYear = +this.value;

        if (endYear < startYear) {
            startYear = endYear;
            startInput.property("value", startYear);
        }

        updateChart();
    });

    //interactive legend
    const legend = controls.append("div")
        .attr("class", "chart-legend");

    //update the chart
    function updateChart() {

        tooltip.style("opacity", 0);

        const filteredData = lineData.filter(d =>
            selectedParks.includes(d.park_id) &&
            !hiddenParks.has(d.park_id) &&
            d.year >= startYear &&
            d.year <= endYear
        );

        const groupedData = d3.groups(
            filteredData,
            d => d.park_id
        );

        //update scale domains
        x.domain(startYear === endYear
            ? [startYear - 1, endYear + 1]
            : [startYear, endYear]);

        y.domain([
            0,
            d3.max(filteredData, d => d.visits) || 1
        ]).nice();

        //update axes
        xAxis.call(
            d3.axisBottom(x)
                .ticks(Math.min(10, endYear - startYear + 1))
                .tickFormat(d3.format("d"))
        );

        yAxis.call(
            d3.axisLeft(y)
                .ticks(6)
                .tickFormat(d3.format("~s"))
        );

        //horizontal gridlines
        gridlines.call(
            d3.axisLeft(y)
                .ticks(6)
                .tickSize(-width)
                .tickFormat("")
        );

        //line generator
        const line = d3.line()
            .defined(d => Number.isFinite(d.visits))
            .x(d => x(d.year))
            .y(d => y(d.visits));

        //one line per selected park
        lineLayer.selectAll(".park-line")
            .data(groupedData, d => d[0])
            .join("path")
            .attr("class", "park-line")
            .attr("fill", "none")
            .attr("stroke", d => color(d[0]))
            .attr("stroke-width", 2.5)
            .attr("d", d => {

                const records = new Map(
                    d[1].map(row => [row.year, row])
                );

                //preserve gaps for missing years
                const series = d3.range(startYear, endYear + 1)
                    .map(year => records.get(year) || {
                        year: year,
                        visits: null
                    });

                return line(series);
            });

        //hoverable data points
        pointLayer.selectAll(".data-point")
            .data(filteredData, d => `${d.park_id}-${d.year}`)
            .join("circle")
            .attr("class", "data-point")
            .attr("cx", d => x(d.year))
            .attr("cy", d => y(d.visits))
            .attr("r", 4)
            .attr("fill", d => color(d.park_id))
            .attr("opacity", 0.65)

            .on("mouseover", function (event, d) {

                d3.select(this)
                    .attr("r", 7)
                    .attr("opacity", 1);

                tooltip
                    .style("opacity", 1)
                    .html(`
                        <strong>${d.park_name}</strong><br>
                        Year: ${d.year}<br>
                        Recreation visits:
                        ${d3.format(",")(d.visits)}
                    `);
            })

            .on("mousemove", event => {

                tooltip
                    .style("left", `${event.pageX + 15}px`)
                    .style("top", `${event.pageY - 30}px`);
            })

            .on("mouseout", function () {

                d3.select(this)
                    .attr("r", 4)
                    .attr("opacity", 0.65);

                tooltip.style("opacity", 0);
            });

        updateLegend();
    }

    //update interactive legend
    function updateLegend() {

        legend.selectAll("*").remove();

        selectedParks.forEach(parkId => {

            const item = legend.append("div")
                .attr("class", "legend-item")
                .style("opacity",
                    hiddenParks.has(parkId) ? 0.4 : 1
                );

            item.append("span")
                .attr("class", "legend-color")
                .style("background-color", color(parkId));

            item.append("button")
                .attr("class", "legend-name")
                .text(parkNames.get(parkId))
                .on("click", () => {

                    if (hiddenParks.has(parkId)) {
                        hiddenParks.delete(parkId);
                    } else {
                        hiddenParks.add(parkId);
                    }

                    updateChart();
                });

            item.append("button")
                .attr("class", "remove-park")
                .attr("aria-label", `Remove ${parkNames.get(parkId)}`)
                .text("×")
                .on("click", () => {

                    selectedParks = selectedParks.filter(
                        id => id !== parkId
                    );

                    hiddenParks.delete(parkId);

                    updateChart();
                });
        });
    }

    //future map integration
    window.updateLineChartParks = function (parkIds) {

        selectedParks = [...new Set(parkIds)]
            .filter(id =>
                availableParks.some(p => p.park_id === id)
            );

        hiddenParks.clear();

        updateChart();
    };

    //initial chart render
    updateChart();

}).catch(error => {
    console.error("Error loading line chart:", error);
});