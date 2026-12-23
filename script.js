const expenseForm = document.getElementById("expenseForm");
const dateInput = document.getElementById("date");
const timeInput = document.getElementById("time");
const amountInput = document.getElementById("amount");
const noteInput = document.getElementById("note");

const submitBtn = document.getElementById("submitBtn");
const cancelEditBtn = document.getElementById("cancelEdit");

const expenseList = document.getElementById("expenseList");
const totalDisplay = document.getElementById("total");
const averageDisplay = document.getElementById("average");
const todayTotalDisplay = document.getElementById("todayTotal");

const timeWheel = document.getElementById("timeWheel");
const timePrev = document.getElementById("timePrev");
const timeCurrent = document.getElementById("timeCurrent");
const timeNext = document.getElementById("timeNext");

let expenses = [];
let editingId = null;

let weekdayChart = null;
let hourChart = null;
let weekChart = null;


// ====================================
// Flask API
// ====================================

async function apiRequest(url, options = {}) {
    const response = await fetch(url, {
        ...options,
        headers: {
            "Content-Type": "application/json",
            ...(options.headers || {})
        }
    });

    let result = {};

    try {
        result = await response.json();
    } catch (error) {
        // 沒有 JSON 回應時使用預設錯誤訊息
    }

    if (!response.ok) {
        throw new Error(result.error || "伺服器發生錯誤");
    }

    return result;
}


// 從 SQLite 載入資料
async function loadData() {
    try {
        const data = await apiRequest("/api/data");

        expenses = (data.expenses || []).map(expense => ({
            ...expense,
            id: Number(expense.id),
            time: String(expense.time).padStart(2, "0"),
            amount: Number(expense.amount),
            note: expense.note || ""
        }));

        renderAll();

    } catch (error) {
        alert("無法讀取資料庫：" + error.message);
    }
}


// ====================================
// 日期及金額工具
// ====================================

function getToday() {
    const now = new Date();

    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, "0");
    const day = String(now.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}


function dateToObject(dateString) {
    const [year, month, day] = dateString.split("-").map(Number);

    return new Date(year, month - 1, day);
}


function formatDate(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");

    return `${year}-${month}-${day}`;
}


function formatDateLabel(dateString) {
    const [year, month, day] = dateString.split("-");

    return `${year}/${Number(month)}/${Number(day)}`;
}


function formatMoney(amount) {
    return Number(amount).toLocaleString("zh-TW", {
        maximumFractionDigits: 0
    });
}


// ====================================
// 上下轉動式時間選擇器
// ====================================

function setTimeValue(value) {
    const hour = ((Number(value) % 24) + 24) % 24;

    const previousHour = (hour + 23) % 24;
    const nextHour = (hour + 1) % 24;

    timeInput.value = String(hour).padStart(2, "0");

    timePrev.textContent =
        `${String(previousHour).padStart(2, "0")}:00`;

    timeCurrent.textContent =
        `${String(hour).padStart(2, "0")}:00`;

    timeNext.textContent =
        `${String(nextHour).padStart(2, "0")}:00`;

    timeWheel.setAttribute("aria-valuenow", String(hour));

    timeWheel.setAttribute(
        "aria-valuetext",
        `${String(hour).padStart(2, "0")}:00`
    );
}


// 時間轉輪速度：300 毫秒
let lastWheelActionTime = 0;

timeWheel.addEventListener("wheel", function(event) {
    event.preventDefault();

    const now = Date.now();

    if (now - lastWheelActionTime < 16) {
        return;
    }

    lastWheelActionTime = now;

    const currentHour = Number(timeInput.value);
    const change = event.deltaY > 0 ? 1 : -1;

    setTimeValue(currentHour + change);

}, { passive: false });


// 鍵盤上下鍵
timeWheel.addEventListener("keydown", function(event) {
    if (event.key === "ArrowUp") {
        event.preventDefault();
        setTimeValue(Number(timeInput.value) - 1);
    }

    if (event.key === "ArrowDown") {
        event.preventDefault();
        setTimeValue(Number(timeInput.value) + 1);
    }
});


// 點選上下方時間
timePrev.addEventListener("click", function() {
    setTimeValue(Number(timeInput.value) - 1);
});

timeNext.addEventListener("click", function() {
    setTimeValue(Number(timeInput.value) + 1);
});


// 取得目前選擇的時間
function getTimeValue() {
    const hour = Number(timeInput.value);

    if (
        !Number.isInteger(hour) ||
        hour < 0 ||
        hour > 23
    ) {
        return null;
    }

    return String(hour).padStart(2, "0");
}


// ====================================
// 預設日期與時間
// ====================================

dateInput.value = getToday();
dateInput.max = getToday();

document.getElementById("statsDate").value = getToday();
document.getElementById("statsDate").max = getToday();

setTimeValue(new Date().getHours());


// ====================================
// 每週及每月日期範圍
// ====================================

function getWeekRange(dateString) {
    const date = dateToObject(dateString);
    const day = date.getDay();

    const monday = new Date(date);

    monday.setDate(
        date.getDate() - (day === 0 ? 6 : day - 1)
    );

    const sunday = new Date(monday);
    sunday.setDate(monday.getDate() + 6);

    return {
        start: formatDate(monday),
        end: formatDate(sunday)
    };
}


function getMonthRange(dateString) {
    const date = dateToObject(dateString);

    const year = date.getFullYear();
    const month = date.getMonth();

    return {
        start: formatDate(new Date(year, month, 1)),
        end: formatDate(new Date(year, month + 1, 0))
    };
}


// ====================================
// 花費統計
// ====================================

function getExpensesInRange(start, end) {
    return expenses.filter(expense => {
        return expense.date >= start && expense.date <= end;
    });
}


// 過去期間以完整天數計算
// 目前期間只計算到今天，不計算未來日期
function calculateStats(start, end) {
    const today = getToday();

    const effectiveEnd = end < today ? end : today;

    if (start > effectiveEnd) {
        return {
            total: 0,
            average: 0,
            days: 0
        };
    }

    const rangeExpenses = getExpensesInRange(
        start,
        effectiveEnd
    );

    const total = rangeExpenses.reduce((sum, expense) => {
        return sum + Number(expense.amount);
    }, 0);

    const startDate = dateToObject(start);
    const endDate = dateToObject(effectiveEnd);

    const days = Math.round(
        (endDate - startDate) / 86400000
    ) + 1;

    const average = days > 0 ? total / days : 0;

    return {
        total,
        average,
        days
    };
}


// ====================================
// 首頁花費統計
// ====================================

function updateHomeStats() {
    const today = getToday();
    const week = getWeekRange(today);

    const todayStats = calculateStats(today, today);
    const weekStats = calculateStats(week.start, week.end);

    todayTotalDisplay.textContent =
        formatMoney(todayStats.total);

    totalDisplay.textContent =
        formatMoney(weekStats.total);

    averageDisplay.textContent =
        weekStats.average.toFixed(1);
}


// ====================================
// 消費紀錄列表
// ====================================

function renderExpenses() {
    expenseList.innerHTML = "";

    if (expenses.length === 0) {
        expenseList.textContent = "目前還沒有消費紀錄。";
        return;
    }

    expenses.forEach(expense => {
        const item = document.createElement("div");

        item.className = "expense-item";
        item.id = `expense-${expense.id}`;

        const info = document.createElement("div");
        info.className = "expense-info";

        const dateText = document.createElement("div");
        dateText.textContent = `日期：${expense.date}`;

        const timeText = document.createElement("div");
        timeText.textContent = `時間：${expense.time}:00`;

        const amountText = document.createElement("div");
        amountText.textContent =
            `金額：$${formatMoney(expense.amount)}`;

        const noteText = document.createElement("div");
        noteText.textContent = `備註：${expense.note || "無"}`;

        info.append(
            dateText,
            timeText,
            amountText,
            noteText
        );

        const actions = document.createElement("div");
        actions.className = "expense-actions";

        const editBtn = document.createElement("button");

        editBtn.textContent = "修改";
        editBtn.className = "edit-btn";

        editBtn.addEventListener("click", () => {
            editExpense(expense.id);
        });

        const deleteBtn = document.createElement("button");

        deleteBtn.textContent = "刪除";
        deleteBtn.className = "delete-btn";

        deleteBtn.addEventListener("click", () => {
            deleteExpense(expense.id);
        });

        actions.append(editBtn, deleteBtn);
        item.append(info, actions);

        expenseList.appendChild(item);
    });
}


// ====================================
// 新增及修改消費紀錄
// ====================================

expenseForm.addEventListener("submit", async function(event) {
    event.preventDefault();

    const time = getTimeValue();

    if (time === null) {
        alert("請使用時間轉輪選擇正確的小時。");
        return;
    }

    const expense = {
        date: dateInput.value,
        time: time,
        amount: Number(amountInput.value),
        note: noteInput.value.trim()
    };

    if (!expense.date || expense.amount <= 0) {
        alert("請輸入正確的日期與金額。");
        return;
    }

    try {
        if (editingId === null) {
            await apiRequest("/api/expenses", {
                method: "POST",
                body: JSON.stringify(expense)
            });

            alert("新增成功！");

        } else {
            await apiRequest(`/api/expenses/${editingId}`, {
                method: "PUT",
                body: JSON.stringify(expense)
            });

            alert("修改成功！");
        }

        resetForm();
        await loadData();

    } catch (error) {
        alert("操作失敗：" + error.message);
    }
});


// 修改紀錄
function editExpense(id) {
    const expense = expenses.find(item => item.id === id);

    if (!expense) {
        alert("找不到這筆紀錄。");
        return;
    }

    editingId = id;

    dateInput.value = expense.date;
    setTimeValue(Number(expense.time));
    amountInput.value = expense.amount;
    noteInput.value = expense.note || "";

    submitBtn.textContent = "儲存修改";
    submitBtn.className = "save-btn";

    cancelEditBtn.hidden = false;

    window.scrollTo({
        top: 0,
        behavior: "smooth"
    });
}


// 取消修改
cancelEditBtn.addEventListener("click", resetForm);


function resetForm() {
    editingId = null;

    expenseForm.reset();

    dateInput.value = getToday();
    setTimeValue(new Date().getHours());

    submitBtn.textContent = "新增紀錄";
    submitBtn.className = "save-btn";

    cancelEditBtn.hidden = true;
}


// 刪除紀錄
async function deleteExpense(id) {
    if (!confirm("確定要刪除這筆紀錄嗎？")) {
        return;
    }

    try {
        await apiRequest(`/api/expenses/${id}`, {
            method: "DELETE"
        });

        if (editingId === id) {
            resetForm();
        }

        await loadData();

    } catch (error) {
        alert("刪除失敗：" + error.message);
    }
}


// ====================================
// 頁面切換
// ====================================

document.getElementById("showRecord").addEventListener("click", function() {
    document.getElementById("recordSection").hidden = false;
    document.getElementById("statsSection").hidden = true;

    this.classList.add("active");
    document.getElementById("showStats").classList.remove("active");
});


document.getElementById("showStats").addEventListener("click", function() {
    document.getElementById("recordSection").hidden = true;
    document.getElementById("statsSection").hidden = false;

    this.classList.add("active");
    document.getElementById("showRecord").classList.remove("active");

    updateStatistics();
});


document.getElementById("statsDate").addEventListener(
    "change",
    updateStatistics
);


// ====================================
// 統計分析
// ====================================

function updateStatistics() {
    const selectedDate =
        document.getElementById("statsDate").value;

    if (!selectedDate) return;

    // 每週統計
    const week = getWeekRange(selectedDate);

    const weekStats = calculateStats(
        week.start,
        week.end
    );

    document.getElementById("weekRangeLabel").textContent =
        `${formatDateLabel(week.start)}～${formatDateLabel(week.end)}`;

    document.getElementById("weekTotal").textContent =
        formatMoney(weekStats.total);

    document.getElementById("weekAverage").textContent =
        weekStats.average.toFixed(1);


    // 每月統計
    const month = getMonthRange(selectedDate);
    const date = dateToObject(selectedDate);

    document.getElementById("monthRangeLabel").textContent =
        `${date.getFullYear()}年${date.getMonth() + 1}月`;

    const monthStats = calculateStats(
        month.start,
        month.end
    );

    document.getElementById("monthTotal").textContent =
        formatMoney(monthStats.total);

    document.getElementById("monthAverage").textContent =
        monthStats.average.toFixed(1);


    updateDailyChart(selectedDate);
    updateWeekdayChart();
    updateHourChart();
    updateWeekChart(selectedDate);
}


// ====================================
// 當日消費明細圖表
// ====================================

function updateDailyChart(selectedDate) {
    const dailyExpenses = expenses
        .filter(expense => expense.date === selectedDate)
        .sort((a, b) => {
            return (
                Number(a.time) - Number(b.time) ||
                a.id - b.id
            );
        });

    const total = dailyExpenses.reduce((sum, expense) => {
        return sum + Number(expense.amount);
    }, 0);

    document.getElementById("dailyDateLabel").textContent =
        formatDateLabel(selectedDate);

    document.getElementById("dailySummary").textContent =
        `當日總花費：$${formatMoney(total)}｜消費次數：${dailyExpenses.length} 次`;


    const chartContainer = document.getElementById("dailyChart");
    const chartHint = document.getElementById("dailyChartHint");
    const emptyMessage = document.getElementById("dailyChartEmpty");

    const dailyNotes = document.getElementById("dailyNotes");
    const dailyNotesList = document.getElementById("dailyNotesList");


    // 清除舊圖表及備註
    chartContainer.innerHTML = "";
    dailyNotesList.innerHTML = "";


    chartHint.hidden = dailyExpenses.length === 0;
    emptyMessage.hidden = dailyExpenses.length > 0;


    // =================================
    // 整理每個小時的消費
    // =================================

    const hourlyExpenses = Array.from(
        { length: 24 },
        () => []
    );

    const hourlyTotals = Array(24).fill(0);

    dailyExpenses.forEach(expense => {
        const hour = Number(expense.time);

        if (hour >= 0 && hour < 24) {
            hourlyExpenses[hour].push(expense);
            hourlyTotals[hour] += Number(expense.amount);
        }
    });


    // 找出最高時段金額，作為圖表比例
    const maxHourlyTotal = Math.max(...hourlyTotals);

    const chartMax = maxHourlyTotal > 0
        ? Math.ceil(maxHourlyTotal / 4) * 4
        : 100;

    const plotHeight = 340;


    // =================================
    // 建立圖表標題
    // =================================

    const caption = document.createElement("div");

    caption.className = "daily-chart-caption";
    caption.textContent = "消費金額（元）";

    chartContainer.appendChild(caption);


    // =================================
    // 建立圖表主體
    // =================================

    const grid = document.createElement("div");
    grid.className = "daily-chart-grid";


    // 左側金額刻度
    const yAxis = document.createElement("div");
    yAxis.className = "daily-y-axis";

    for (let i = 4; i >= 0; i--) {
        const tick = document.createElement("span");

        const value = chartMax * i / 4;

        tick.textContent = formatMoney(value);

        yAxis.appendChild(tick);
    }


    // 24 小時欄位
    const columns = document.createElement("div");
    columns.className = "daily-chart-columns";


    for (let hour = 0; hour < 24; hour++) {
        const column = document.createElement("div");
        column.className = "daily-hour-column";


        // 每個小時的長條區域
        const barArea = document.createElement("div");
        barArea.className = "daily-bar-area";


        // 這個小時的消費堆疊
        const stack = document.createElement("div");
        stack.className = "daily-bar-stack";


        // 只有這個小時的消費會放進這個欄位
        hourlyExpenses[hour].forEach((expense, index) => {
            const segment = document.createElement("button");

            segment.type = "button";
            segment.className = "daily-bar-segment";

            // 每筆消費使用不同顏色
            const hue = (
                (index * 137.508) + (hour * 19)
            ) % 360;

            segment.style.backgroundColor =
                `hsl(${hue}, 68%, 56%)`;

            segment.style.borderColor =
                `hsl(${hue}, 68%, 42%)`;


            // 依照金額比例決定長條高度
            const segmentHeight = Math.max(
                4,
                Number(expense.amount) / chartMax * plotHeight
            );

            segment.style.height = `${segmentHeight}px`;


            // 滑鼠移上去可查看這筆消費內容
            const note = expense.note || "無備註";

            segment.title =
                `${expense.time}:00｜${note}｜$${formatMoney(expense.amount)}`;

            segment.setAttribute(
                "aria-label",
                `${expense.time}:00，${note}，${expense.amount} 元`
            );


            // 點擊只跳轉這一筆消費
            segment.addEventListener("click", function() {
                jumpToExpense(expense.id);
            });

            stack.appendChild(segment);
        });


        barArea.appendChild(stack);


        // 時間標籤
        const label = document.createElement("div");

        label.className = "daily-hour-label";
        label.textContent =
            `${String(hour).padStart(2, "0")}:00`;


        column.append(barArea, label);
        columns.appendChild(column);
    }


    grid.append(yAxis, columns);
    chartContainer.appendChild(grid);


    // =================================
    // 備註依時間分組
    // =================================

    const notesByHour = new Map();

    dailyExpenses.forEach(expense => {
        const note = expense.note.trim();

        if (!note) return;

        const hour = Number(expense.time);

        if (!notesByHour.has(hour)) {
            notesByHour.set(hour, []);
        }

        notesByHour.get(hour).push(note);
    });


    const sortedNoteHours = [...notesByHour.keys()].sort(
        (a, b) => a - b
    );


    sortedNoteHours.forEach(hour => {
        const group = document.createElement("div");
        group.className = "daily-note-group";

        const time = document.createElement("div");
        time.className = "daily-note-time";

        time.textContent =
            `${String(hour).padStart(2, "0")}:00`;

        const tags = document.createElement("div");
        tags.className = "daily-note-tags";

        notesByHour.get(hour).forEach(noteText => {
            const tag = document.createElement("span");

            tag.className = "daily-note-tag";
            tag.textContent = noteText;

            tags.appendChild(tag);
        });

        group.append(time, tags);
        dailyNotesList.appendChild(group);
    });


    dailyNotes.hidden = sortedNoteHours.length === 0;
}


// ====================================
// 點選單筆消費後跳轉
// ====================================

function jumpToExpense(id) {
    document.getElementById("showRecord").click();

    requestAnimationFrame(() => {
        const target =
            document.getElementById(`expense-${id}`);

        if (!target) return;

        target.scrollIntoView({
            behavior: "smooth",
            block: "center"
        });

        target.classList.add("highlight");

        setTimeout(() => {
            target.classList.remove("highlight");
        }, 3000);
    });
}


// ====================================
// 星期別花費分析
// ====================================

function updateWeekdayChart() {
    const labels = [
        "星期日",
        "星期一",
        "星期二",
        "星期三",
        "星期四",
        "星期五",
        "星期六"
    ];

    const totals = Array(7).fill(0);
    const counts = Array(7).fill(0);


    const validDates = expenses
        .map(expense => expense.date)
        .filter(date => date <= getToday())
        .sort();

    if (validDates.length > 0) {
        const startDate = dateToObject(validDates[0]);
        const endDate = dateToObject(getToday());

        const current = new Date(startDate);

        while (current <= endDate) {
            counts[current.getDay()]++;
            current.setDate(current.getDate() + 1);
        }
    }


    expenses.forEach(expense => {
        if (expense.date > getToday()) return;

        const day = dateToObject(expense.date).getDay();

        totals[day] += Number(expense.amount);
    });


    const averages = totals.map((total, index) => {
        return counts[index] > 0
            ? total / counts[index]
            : 0;
    });


    if (weekdayChart) {
        weekdayChart.destroy();
    }

    weekdayChart = new Chart(
        document.getElementById("weekdayChart"),
        {
            type: "bar",

            data: {
                labels: labels,

                datasets: [{
                    label: "平均每日花費",
                    data: averages
                }]
            },

            options: {
                responsive: true,

                scales: {
                    y: {
                        beginAtZero: true
                    }
                }
            }
        }
    );
}


// ====================================
// 24 小時消費分析
// ====================================

function updateHourChart() {
    const totals = Array(24).fill(0);
    const counts = Array(24).fill(0);

    expenses.forEach(expense => {
        const hour = Number(expense.time);

        if (hour >= 0 && hour < 24) {
            totals[hour] += Number(expense.amount);
            counts[hour]++;
        }
    });


    if (hourChart) {
        hourChart.destroy();
    }

    hourChart = new Chart(
        document.getElementById("hourChart"),
        {
            type: "bar",

            data: {
                labels: Array.from({ length: 24 }, (_, i) => {
                    return `${String(i).padStart(2, "0")}:00`;
                }),

                datasets: [
                    {
                        label: "消費金額",
                        data: totals
                    },
                    {
                        label: "消費筆數",
                        data: counts,
                        yAxisID: "countAxis"
                    }
                ]
            },

            options: {
                responsive: true,

                scales: {
                    y: {
                        beginAtZero: true,
                        position: "left"
                    },

                    countAxis: {
                        beginAtZero: true,
                        position: "right",

                        grid: {
                            drawOnChartArea: false
                        }
                    }
                }
            }
        }
    );
}


// ====================================
// 每週花費趨勢
// ====================================

function updateWeekChart(selectedDate) {
    const selectedWeek = getWeekRange(selectedDate);
    const selectedMonday = dateToObject(selectedWeek.start);

    const labels = [];
    const totals = [];


    // 選定週及之前七週
    for (let i = 7; i >= 0; i--) {
        const monday = new Date(selectedMonday);

        monday.setDate(monday.getDate() - i * 7);

        const sunday = new Date(monday);
        sunday.setDate(monday.getDate() + 6);

        const start = formatDate(monday);
        const end = formatDate(sunday);

        const weekExpenses = getExpensesInRange(start, end);

        const total = weekExpenses.reduce((sum, expense) => {
            return sum + Number(expense.amount);
        }, 0);

        labels.push(
            `${monday.getMonth() + 1}/${monday.getDate()}` +
            `-${sunday.getMonth() + 1}/${sunday.getDate()}`
        );

        totals.push(total);
    }


    if (weekChart) {
        weekChart.destroy();
    }

    weekChart = new Chart(
        document.getElementById("weekChart"),
        {
            type: "line",

            data: {
                labels: labels,

                datasets: [{
                    label: "每週總花費",
                    data: totals,
                    tension: 0.3
                }]
            },

            options: {
                responsive: true,

                scales: {
                    x: {
                        ticks: {
                            autoSkip: false,
                            maxRotation: 45,
                            minRotation: 0
                        }
                    },

                    y: {
                        beginAtZero: true
                    }
                }
            }
        }
    );
}


// ====================================
// 更新所有畫面
// ====================================

function renderAll() {
    renderExpenses();
    updateHomeStats();

    if (!document.getElementById("statsSection").hidden) {
        updateStatistics();
    }
}


// 初始載入
loadData();