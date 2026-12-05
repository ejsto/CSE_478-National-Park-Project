Promise.all([
    d3.csv("data/parks.csv"),
    d3.csv("data/visitation_monthly.csv", d3.autoType)
]).then(([parks, monthlyData]) => {

    //data prep
    const parkNames = new Map(
        parks.map(d => [d.park_id, d.park_name])
    );

    const heatmapData = monthlyData
        .filter(d =>
            parkNames.has(d.park_id) &&
            Number.isFinite(d.recreation_visits) &&
            Number.isFinite(d.year) &&
            Number.isInteger(d.month) &&
            d.month >= 1 &&
            d.month <= 12
        )
        .map(d => ({
            park_id: d.park_id,
            park_name: parkNames.get(d.park_id),
            year: d.year,
            month: d.month,
            visits: d.recreation_visits
        }));

    const years = Array.from(
        new Set(heatmapData.map(d => d.year))
    ).sort(d3.descending);

    const months = [
        "Jan", "Feb", "Mar", "Apr",
        "May", "Jun", "Jul", "Aug",
        "Sep", "Oct", "Nov", "Dec"
    ];

    const fullMonths = [
        "January", "February", "March", "April",
        "May", "June", "July", "August",
        "September", "October", "November", "December"
    ];

    let selectedYear = years[0];
    let selectedMetric = "visits";
    let selectedSort = "total";
    let selectedLimit = 15;

    //fixed color scale across years
    const maxMonthlyVisits = d3.max(
        heatmapData, d => d.visits
    ) || 1;

    //interactive controls
    const controls = d3.select("#heatmap-controls");

    const controlRow = controls.append("div")
        .attr("class", "control-row");

    //year dropdown
    controlRow.append("label")
        .text("Year:");

    const yearDropdown = controlRow.append("select")
        .attr("aria-label", "Heatmap year");

    yearDropdown.selectAll("option")
        .data(years)
        .join("option")
        .attr("value", d => d)
        .text(d => d);

    yearDropdown.property("value", selectedYear);

    yearDropdown.on("change", function () {
        selectedYear = +this.value;
        updateHeatmap();
    });

    //metric dropdown
    controlRow.append("label")
        .text("Display:");

    const metricDropdown = controlRow.append("select")
        .attr("aria-label", "Visitation metric");

    metricDropdown.selectAll("option")
        .data([
            { value: "visits", label: "Total visits" },
            { value: "percent", label: "% of annual visits" }
        ])
        .join("option")
        .attr("value", d => d.value)
        .text(d => d.label);

    metricDropdown.on("change", function () {
        selectedMetric = this.value;
        updateHeatmap();
    });

    //sorting dropdown
    controlRow.append("label")
        .text("Sort parks:");

    const sortDropdown = controlRow.append("select")
        .attr("aria-label", "Park sorting");

    sortDropdown.selectAll("option")
        .data([
            { value: "total", label: "Most visited" },
            { value: "alpha", label: "Alphabetical" }
        ])
        .join("option")
        .attr("value", d => d.value)
        .text(d => d.label);

    sortDropdown.on("change", function () {
        selectedSort = this.value;
        updateHeatmap();
    });

    //mumber of parks dropdown
    controlRow.append("label")
        .text("Show:");

    const limitDropdown = controlRow.append("select")
        .attr("aria-label", "Number of parks");

    limitDropdown.selectAll("option")
        .data([
            { value: 15, label: "Top 15 parks" },
            { value: 30, label: "Top 30 parks" },
            { value: parks.length, label: "All parks" }
        ])
        .join("option")
        .attr("value", d => d.value)
        .text(d => d.label);

    limitDropdown.on("change", function () {
        selectedLimit = +this.value;
        updateHeatmap();
    });

    //chart and tooltip
    const container = d3.select("#heatmap");

    const legendContainer = container.append("div")
        .attr("class", "heatmap-legend");

    const svg = container.append("svg")
        .attr("width", "100%");

    const tooltip = d3.select("body")
        .append("div")
        .attr("class", "visitation-tooltip");

    const margin = {
        top: 40,
        right: 25,
        bottom: 20,
        left: 210
    };

    const totalWidth = 1050;
    const width = totalWidth - margin.left - margin.right;
    const rowHeight = 28;

    //update heatmap
    function updateHeatmap() {

        svg.selectAll("*").remove();
        legendContainer.selectAll("*").remove();
        tooltip.style("opacity", 0);

        const yearData = heatmapData.filter(
            d => d.year === selectedYear
        );

        //group the monthly data by park
        const grouped = d3.group(
            yearData, d => d.park_id
        );

        let parkSummary = Array.from(
            grouped,
            ([parkId, records]) => ({
                park_id: parkId,
                park_name: parkNames.get(parkId),
                total: d3.sum(records, d => d.visits),
                complete: new Set(
                    records.map(d => d.month)
                ).size === 12
            })
        );

        //select the most visited parks first
        parkSummary.sort(
            (a, b) => d3.descending(a.total, b.total)
        );

        parkSummary = parkSummary.slice(0, selectedLimit);

        //apply alphabetical sorting if selected
        if (selectedSort === "alpha") {
            parkSummary.sort(
                (a, b) => d3.ascending(
                    a.park_name, b.park_name
                )
            );
        }

        //create a cell for every park/month combination
        const cells = parkSummary.flatMap(park => {

            const records = grouped.get(park.park_id);

            const monthlyVisits = d3.rollup(
                records,
                values => d3.sum(values, d => d.visits),
                d => d.month
            );

            return d3.range(1, 13).map(month => {

                const visits = monthlyVisits.has(month)
                    ? monthlyVisits.get(month)
                    : null;

                const percent =
                    visits !== null &&
                    park.complete &&
                    park.total > 0
                        ? visits / park.total * 100
                        : null;

                return {
                    park_id: park.park_id,
                    park_name: park.park_name,
                    month: month,
                    year: selectedYear,
                    visits: visits,
                    percent: percent,
                    value: selectedMetric === "visits"
                        ? visits
                        : percent
                };
            });
        });

        //dimensions and scales
        const height = parkSummary.length * rowHeight;

        svg.attr(
            "viewBox",
            `0 0 ${totalWidth} ${
                height + margin.top + margin.bottom
            }`
        );

        const chart = svg.append("g")
            .attr("transform",
                `translate(${margin.left},${margin.top})`
            );

        const x = d3.scaleBand()
            .domain(d3.range(1, 13))
            .range([0, width])
            .padding(0.06);

        const y = d3.scaleBand()
            .domain(parkSummary.map(d => d.park_id))
            .range([0, height])
            .padding(0.08);

        const maxValue = selectedMetric === "visits"
            ? maxMonthlyVisits
            : 100;

        const color = d3.scaleSequential()
            .domain([0, maxValue])
            .interpolator(d3.interpolateGreens)
            .clamp(true);

        //Axes
        chart.append("g")
            .attr("class", "heatmap-axis")
            .call(
                d3.axisTop(x)
                    .tickFormat(d => months[d - 1])
                    .tickSize(0)
            );

        chart.append("g")
            .attr("class", "heatmap-axis")
            .call(
                d3.axisLeft(y)
                    .tickFormat(d => parkNames.get(d))
                    .tickSize(0)
                    .tickPadding(10)
            );

        //configure heatmap cells
        chart.selectAll(".heatmap-cell")
            .data(cells)
            .join("rect")
            .attr("class", "heatmap-cell")
            .attr("x", d => x(d.month))
            .attr("y", d => y(d.park_id))
            .attr("width", x.bandwidth())
            .attr("height", y.bandwidth())
            .attr("rx", 3)
            .attr("fill", d =>
                d.value === null
                    ? "#e5e5e5"
                    : color(d.value)
            )

            .on("mouseover", function (event, d) {

                d3.select(this)
                    .attr("stroke", "#244734")
                    .attr("stroke-width", 2);

                const visitsText = d.visits === null
                    ? "No data"
                    : d3.format(",")(d.visits);

                const percentText = d.percent === null
                    ? "Unavailable"
                    : d3.format(".1f")(d.percent) + "%";

                tooltip
                    .style("opacity", 1)
                    .html(`
                        <strong>${d.park_name}</strong><br>
                        ${fullMonths[d.month - 1]} ${d.year}<br>
                        Recreation visits: ${visitsText}<br>
                        Annual share: ${percentText}
                    `);
            })

            .on("mousemove", event => {
                tooltip
                    .style("left", `${event.pageX + 15}px`)
                    .style("top", `${event.pageY - 30}px`);
            })

            .on("mouseout", function () {

                d3.select(this)
                    .attr("stroke", "none");

                tooltip.style("opacity", 0);
            });

        //color legend
        legendContainer.append("div")
            .attr("class", "heatmap-legend-title")
            .text(
                selectedMetric === "visits"
                    ? "Monthly Recreation Visits"
                    : "Percentage of Annual Visits"
            );

        const legendWidth = 300;
        const legendHeight = 45;

        const legendSvg = legendContainer.append("svg")
            .attr("viewBox", "0 0 320 45")
            .attr("width", 320)
            .attr("height", legendHeight);

        const legendScale = d3.scaleLinear()
            .domain([0, maxValue])
            .range([0, legendWidth]);

        const steps = 100;

        legendSvg.selectAll("rect")
            .data(d3.range(steps))
            .join("rect")
            .attr("x", d => 10 + d * legendWidth / steps)
            .attr("y", 0)
            .attr("width", legendWidth / steps + 0.5)
            .attr("height", 14)
            .attr("fill", d =>
                color(d / (steps - 1) * maxValue)
            );

        legendSvg.append("g")
            .attr("transform", "translate(10,14)")
            .call(
                d3.axisBottom(legendScale)
                    .ticks(5)
                    .tickFormat(
                        selectedMetric === "visits"
                            ? d3.format("~s")
                            : d => d + "%"
                    )
            );

        /*legendContainer.append("div")
            .attr("class", "missing-data-key")
            .html(`
                <span class="missing-data-swatch"></span>
                Data unavailable
            `);*/

        legendContainer.append("p")
            .attr("class", "heatmap-note")
            .text(
                selectedMetric === "visits"
                    ? "The color scale is consistent across years."
                    : "Annual percentages require all 12 months of data."
            );
    }

    //initial render
    updateHeatmap();

}).catch(error => {
    console.error("Error loading heatmap:", error);
});