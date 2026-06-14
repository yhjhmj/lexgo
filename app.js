const { createApp, ref, computed, onMounted, nextTick } = Vue;

const builtInDictionaries = {
    'cs_core': [
        { id: 'cs1', spelling: 'algorithm', phonetic: 'ˈælgəˌrɪðəm', meaning: 'n. 算法' },
        { id: 'cs2', spelling: 'heuristic', phonetic: 'hjʊˈrɪstɪk', meaning: 'adj. 启发式的 n. 启发式方法' },
        { id: 'cs3', spelling: 'paradigm', phonetic: 'ˈpærəˌdaɪm', meaning: 'n. 范例；编程范式' },
        { id: 'cs4', spelling: 'concurrency', phonetic: 'kənˈkɜrənsi', meaning: 'n. 并发，并发性' },
        { id: 'cs5', spelling: 'latency', phonetic: 'ˈleɪtnsi', meaning: 'n. 延迟，潜伏时间' }
    ],
    'math_model': [
        { id: 'mm1', spelling: 'simulation', phonetic: 'ˌsɪmjəˈleɪʃən', meaning: 'n. 模拟，仿真' },
        { id: 'mm2', spelling: 'optimization', phonetic: 'ˌɑptəməˈzeɪʃən', meaning: 'n. 优化' },
        { id: 'mm3', spelling: 'heuristic', phonetic: 'hjʊˈrɪstɪk', meaning: 'adj. 启发式的' },
        { id: 'mm4', spelling: 'parameter', phonetic: 'pəˈræmətər', meaning: 'n. 参数' },
        { id: 'mm5', spelling: 'stochastic', phonetic: 'stəˈkæstɪk', meaning: 'adj. 随机的' }
    ],
    'general': [
        { id: 'w4', spelling: 'ubiquitous', phonetic: 'juˈbɪkwətəs', meaning: 'adj. 普遍存在的，无所不在的' },
        { id: 'w5', spelling: 'ephemeral', phonetic: 'ɪˈfɛmərəl', meaning: 'adj. 短暂的，朝生暮死的' },
        { id: 'w6', spelling: 'resilient', phonetic: 'rɪˈzɪljənt', meaning: 'adj. 恢复力强的，有弹性的' },
        { id: 'w7', spelling: 'mitigate', phonetic: 'ˈmɪtəˌgeɪt', meaning: 'v. 减轻，缓和' }
    ],
    'cet4': dict_cet4,
    'cet6': dict_cet6
};

const { createApp, ref, computed, nextTick, onMounted } = Vue;

createApp({
    setup() {
        // --- 用户与认证状态 ---
        const currentMode = ref('login'); // login | register | learn | dashboard | settings
        const currentUser = ref(null);
        const authForm = ref({ phone: '', password: '', username: '', dailyQuota: 50 });

        // --- 学习状态 ---
        const wordsData = ref({});
        const currentQueue = ref([]);
        const currentIndex = ref(0);
        const showMeaning = ref(false);
        const isFinished = ref(false);

        const selectedDictKey = ref('cs_core');
        const activeDictionary = ref([]);

        const currentWord = computed(() => {
            if (currentQueue.value.length === 0 || currentIndex.value >= currentQueue.value.length) return null;
            const wordId = currentQueue.value[currentIndex.value];
            return activeDictionary.value.find(w => w.id === wordId);
        });

        // 进度条计算基于每日配额或当前队列长度
        const progress = computed(() => {
            if (!currentUser.value) return 0;
            const quota = currentUser.value.dailyQuota;
            const reviewed = currentUser.value.sessionState.reviewedCount;
            return Math.min(100, Math.round((reviewed / quota) * 100));
        });

        // 获取今日日期字符串用于比对
        const getTodayStr = () => {
            const d = new Date();
            return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
        };

        // --- SM-2算法实现 ---
        const calculateNextReview = (status, response) => {
            const qualityMap = {
                '遗忘': 0, '错误': 1, '困难': 2,
                '模糊': 3, '熟练': 4, '精通': 5
            };
            const quality = qualityMap[response] || 2;
            let { easeFactor, interval, reviewCount } = status;

            if (quality < 3) {
                interval = 1;
                reviewCount = 0;
            } else {
                if (reviewCount === 0) {
                    interval = 1;
                } else if (reviewCount === 1) {
                    interval = 6;
                } else {
                    interval = Math.round(interval * easeFactor);
                }
                reviewCount++;
            }

            const newEaseFactor = easeFactor + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02));
            easeFactor = Math.max(1.3, Math.min(5.0, newEaseFactor));
            interval = Math.min(interval, 365);

            return {
                ...status,
                easeFactor: parseFloat(easeFactor.toFixed(2)),
                interval,
                reviewCount,
                lastReviewAt: Date.now(),
                nextReviewAt: Date.now() + (interval * 24 * 60 * 60 * 1000),
                lastQuality: quality
            };
        };

        // --- 数据库管理 (升级到 Version 2) ---
        const initDB = () => {
            return new Promise((resolve, reject) => {
                const request = indexedDB.open('VocabularySystemDB', 2);
                request.onupgradeneeded = (e) => {
                    const db = e.target.result;
                    if (!db.objectStoreNames.contains('users')) {
                        db.createObjectStore('users', { keyPath: 'phone' });
                    }
                    if (!db.objectStoreNames.contains('user_word_status')) {
                        db.createObjectStore('user_word_status', { keyPath: 'id' });
                    }
                };
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
            });
        };

        // --- 认证方法 ---
        const register = async () => {
            if (!authForm.value.phone || !authForm.value.password || !authForm.value.username) {
                return alert("请填写完整注册信息");
            }
            const db = await initDB();
            const tx = db.transaction('users', 'readwrite');
            const store = tx.objectStore('users');

            const checkReq = store.get(authForm.value.phone);
            checkReq.onsuccess = () => {
                if (checkReq.result) {
                    alert("该手机号已被注册！");
                } else {
                    const newUser = {
                        phone: authForm.value.phone,
                        username: authForm.value.username,
                        password: authForm.value.password,
                        dailyQuota: authForm.value.dailyQuota || 50,
                        customDicts: [],
                        historyLogs: [], // 【修改点1】新增历史记录数组
                        sessionState: {
                            date: getTodayStr(),
                            reviewedCount: 0,
                            queue: [],
                            currentIndex: 0
                        }
                    };
                    store.put(newUser);
                    alert("注册成功！");
                    currentMode.value = 'login';
                }
            };
        };

        const login = async () => {
            const db = await initDB();
            const tx = db.transaction('users', 'readonly');
            const store = tx.objectStore('users');
            const req = store.get(authForm.value.phone);

            req.onsuccess = async () => {
                const user = req.result;
                if (!user || user.password !== authForm.value.password) {
                    alert("手机号或密码错误！");
                    return;
                }
                
                // 【修改点2】兼容老用户，如果没有 historyLogs 则初始化为空数组
                if (!user.historyLogs) user.historyLogs = [];
                
                currentUser.value = user;

                // 恢复用户私有词库或使用默认词库
                if (selectedDictKey.value === 'custom' && user.customDicts.length > 0) {
                    activeDictionary.value = user.customDicts;
                } else {
                    selectedDictKey.value = 'cs_core';
                    activeDictionary.value = builtInDictionaries['cs_core'];
                }

                await loadUserData();
                currentMode.value = 'learn';
            };
        };

        const logout = () => {
            currentUser.value = null;
            authForm.value.password = '';
            currentMode.value = 'login';
        };

        const saveUserContext = async () => {
            if (!currentUser.value) return;
            const db = await initDB();
            const tx = db.transaction('users', 'readwrite');
            tx.objectStore('users').put(JSON.parse(JSON.stringify(currentUser.value)));
        };

        // --- 核心调度逻辑 ---
        const loadUserData = async () => {
            const db = await initDB();
            const tx = db.transaction('user_word_status', 'readonly');
            const store = tx.objectStore('user_word_status');
            const request = store.getAll();

            request.onsuccess = () => {
                const data = request.result;
                const dataMap = {};
                data.forEach(item => {
                    if (item.id.startsWith(currentUser.value.phone + '_')) {
                        dataMap[item.wordId] = item;
                    }
                });

                activeDictionary.value.forEach(word => {
                    if (!dataMap[word.id]) {
                        dataMap[word.id] = {
                            id: `${currentUser.value.phone}_${word.id}`,
                            wordId: word.id,
                            easeFactor: 2.5,
                            interval: 0,
                            nextReviewAt: new Date().getTime(),
                            reviewCount: 0
                        };
                    }
                });

                wordsData.value = dataMap;
                syncSessionState();
            };
        };

        const syncSessionState = async () => {
            const today = getTodayStr();
            const now = Date.now();
            const quota = currentUser.value.dailyQuota;
            const state = currentUser.value.sessionState;

            let pendingWords = activeDictionary.value
                .map(w => w.id)
                .filter(id => {
                    const status = wordsData.value[id];
                    if (!status) return true;
                    return status.nextReviewAt <= now;
                });

            // 更科学的排序：优先级 = 到期时间 + 复习次数权重 + 难度因子
            pendingWords.sort((a, b) => {
                const statusA = wordsData.value[a];
                const statusB = wordsData.value[b];

                // 新单词优先级最高
                if (!statusA && !statusB) return 0;
                if (!statusA) return -1;
                if (!statusB) return 1;

                // 计算优先级分数（分数越低越优先）
                const getPriorityScore = (status) => {
                    const now = Date.now();
                    const overdueDays = Math.max(0, (now - status.nextReviewAt) / (24 * 60 * 60 * 1000));
                    // 过期越久越优先 + 复习次数少越优先 + 难度因子低越优先
                    return - (overdueDays * 10 + (5 - status.reviewCount) * 2 + (2.5 - status.easeFactor));
                };

                return getPriorityScore(statusB) - getPriorityScore(statusA);
            });

            const newQueue = pendingWords.slice(0, quota);

            if (state.date !== today) {
                currentUser.value.sessionState = {
                    date: today,
                    reviewedCount: 0,
                    queue: newQueue,
                    currentIndex: 0
                };
                await saveUserContext();
            } else if (state.queue.length === 0 || state.queue.length - state.currentIndex === 0) {
                currentUser.value.sessionState.queue = newQueue;
                currentUser.value.sessionState.currentIndex = 0;
                await saveUserContext();
            } else {
                const remainingQueue = state.queue.slice(state.currentIndex);
                const existingSet = new Set(remainingQueue);
                const additionalWords = newQueue.filter(id => !existingSet.has(id));

                let mergedQueue = [...remainingQueue, ...additionalWords];
                if (mergedQueue.length > quota) {
                    mergedQueue = mergedQueue.slice(0, quota);
                }

                currentUser.value.sessionState.queue = mergedQueue;
                currentUser.value.sessionState.currentIndex = 0;
                await saveUserContext();
            }

            currentQueue.value = currentUser.value.sessionState.queue;
            currentIndex.value = currentUser.value.sessionState.currentIndex;
            checkFinishState();
        };

        // --- 数据统计函数 ---
        const getLearningStatistics = () => {
            if (!currentUser.value || !activeDictionary.value.length) {
                return { totalWords: 0, mastered: 0, learning: 0, neverReviewed: 0, dueToday: 0, dueThisWeek: 0, retentionRate: 0, averageEaseFactor: 0 };
            }

            const now = Date.now();
            const oneDay = 24 * 60 * 60 * 1000;
            const oneWeek = 7 * oneDay;

            let mastered = 0, learning = 0, neverReviewed = 0, dueToday = 0, dueThisWeek = 0, totalEaseFactor = 0, reviewedWords = 0;

            activeDictionary.value.forEach(word => {
                const status = wordsData.value[word.id];
                if (!status) {
                    neverReviewed++;
                    return;
                }

                if (status.interval >= 21 && status.reviewCount >= 5) {
                    mastered++;
                } else if (status.reviewCount > 0) {
                    learning++;
                }

                // 只统计本周内到期的单词（不包括今天，因为今天用配额计算）
                if (status.nextReviewAt > now && status.nextReviewAt <= now + oneWeek) {
                    dueThisWeek++;
                }

                if (status.reviewCount > 0) {
                    totalEaseFactor += status.easeFactor;
                    reviewedWords++;
                }
            });

            const totalWords = activeDictionary.value.length;
            const retentionRate = totalWords > 0 ? (mastered / totalWords) * 100 : 0;

            // 确保 dueToday 返回的是 0，而不是统计到的到期单词数
            return {
                totalWords, mastered, learning, neverReviewed,
                dueToday: 0,  // ← 确保这里是0
                dueThisWeek,
                retentionRate: Math.round(retentionRate * 10) / 10,
                averageEaseFactor: reviewedWords > 0 ? parseFloat((totalEaseFactor / reviewedWords).toFixed(2)) : 2.5
            };

        // --- 每日复习统计函数（放在外面，不要嵌套）---
        const getDailyStatistics = () => {
            if (!currentUser.value || !currentUser.value.historyLogs) {
                return { dailyCounts: [], totalReviewed: 0, averagePerDay: 0, bestDay: 0 };
            }

            // 按日期统计复习数量
            const dailyMap = new Map();
            const now = Date.now();
            const thirtyDaysAgo = now - 30 * 24 * 60 * 60 * 1000;

            currentUser.value.historyLogs.forEach(log => {
                // 只统计最近30天的数据
                if (log.timestamp >= thirtyDaysAgo) {
                    const dateStr = new Date(log.timestamp).toLocaleDateString('zh-CN');
                    dailyMap.set(dateStr, (dailyMap.get(dateStr) || 0) + 1);
                }
            });

            // 转换为数组并按日期排序
            const dailyCounts = Array.from(dailyMap.entries())
                .map(([date, count]) => ({ date, count }))
                .sort((a, b) => new Date(a.date) - new Date(b.date));

            const totalReviewed = dailyCounts.reduce((sum, d) => sum + d.count, 0);
            const averagePerDay = dailyCounts.length > 0 ? Math.round(totalReviewed / dailyCounts.length) : 0;
            const bestDay = dailyCounts.length > 0 ? Math.max(...dailyCounts.map(d => d.count)) : 0;

            return { dailyCounts, totalReviewed, averagePerDay, bestDay };
        };

        const checkFinishState = () => {
            const state = currentUser.value.sessionState;
            const quotaReached = state.reviewedCount >= currentUser.value.dailyQuota;
            const queueEmpty = currentQueue.value.length === 0 || currentIndex.value >= currentQueue.value.length;
            const noMoreWords = !hasMoreWordsToLearn();

            // 完成条件：达到配额 或 (队列为空且没有更多单词可学)
            isFinished.value = quotaReached || (queueEmpty && noMoreWords);
        };

        // 辅助函数：检查是否还有未学习或到期的单词
        const hasMoreWordsToLearn = () => {
            const now = Date.now();
            return activeDictionary.value.some(word => {
                const status = wordsData.value[word.id];
                if (!status) return true; // 从未复习过的新单词
                return status.nextReviewAt <= now; // 已经到期的单词
            });
        };

        const saveData = async (wordStatus) => {
            const db = await initDB();
            const tx = db.transaction('user_word_status', 'readwrite');
            tx.objectStore('user_word_status').put(JSON.parse(JSON.stringify(wordStatus)));
        };

        const submit = async (response) => {
    if (!currentWord.value) return;

    const wordId = currentWord.value.id;
    const status = wordsData.value[wordId];
    const oldStatus = { ...status };
    const oldReviewedCount = currentUser.value.sessionState.reviewedCount;
    const oldIndex = currentIndex.value;

    // 1. 计算新状态
    const newStatus = calculateNextReview(status, response);
    wordsData.value[wordId] = newStatus;

    // 2. 写入历史日志
    currentUser.value.historyLogs.push({
        wordId: wordId,
        dictKey: selectedDictKey.value,
        action: response,
        timestamp: Date.now()
    });

    showMeaning.value = false;

    // 3. 更新进度
    const state = currentUser.value.sessionState;
    state.reviewedCount++;

    // 4. 如果背错了，把词塞回队尾
    if (['遗忘', '模糊', '困难'].includes(response)) {
        if (!currentQueue.value.includes(wordId)) {
            currentQueue.value.push(wordId);
        }
    }

    currentIndex.value++;

            // --- 【核心修复】自动续命逻辑（防止死循环）---
            if (currentIndex.value >= currentQueue.value.length && state.reviewedCount < currentUser.value.dailyQuota) {
                // 检查是否还有更多单词可学
                if (hasMoreWordsToLearn()) {
                    await syncSessionState();
                    currentIndex.value = 0;
                } else {
                    // 没有更多单词了，标记为完成
                    checkFinishState();
                    return;
                }
            }
    // ----------------------------

    state.currentIndex = currentIndex.value;
    state.queue = currentQueue.value;

    // 5. 保存数据
    try {
        await Promise.all([ saveData(newStatus), saveUserContext() ]);
    } catch (error) {
        // 回滚操作
        wordsData.value[wordId] = oldStatus;
        state.reviewedCount = oldReviewedCount;
        currentIndex.value = oldIndex;
        state.currentIndex = oldIndex;
        currentUser.value.historyLogs.pop();
        console.error('保存失败:', error);
        alert('保存失败，请重试');
        return;
    }

    // 6. 最后检查是否已达成每日 50 个的目标
    checkFinishState();
};

        // --- 视图与词典操作 ---
        
        // 【修改点4】把外面的 renderChart 移到了 setup 内部
        const renderChart = () => {
            const chartDom = document.getElementById('chart-container');
            if (!chartDom) return;

            let myChart = echarts.getInstanceByDom(chartDom);
            if (myChart) myChart.dispose();
            myChart = echarts.init(chartDom);

            // 1. 原有的复习吞吐量图表
            const dateMap = {};
            if (currentUser.value && currentUser.value.historyLogs) {
                currentUser.value.historyLogs.forEach(log => {
                    const dateStr = new Date(log.timestamp).toLocaleDateString();
                    dateMap[dateStr] = (dateMap[dateStr] || 0) + 1;
                });
            }

            const dates = Object.keys(dateMap).sort((a, b) => new Date(a) - new Date(b));
            const counts = dates.map(date => dateMap[date]);

            // 2. 获取每日统计数据
            const dailyStats = getDailyStatistics();

            myChart.setOption({
                backgroundColor: 'transparent',
                title: {
                    text: '学习数据统计看板',
                    textStyle: { color: '#f8fafc', fontSize: 18 },
                    left: 'center'
                },
                tooltip: { trigger: 'axis' },
                legend: {
                    data: ['每日复习数量'],
                    textStyle: { color: '#94a3b8' },
                    top: 30
                },
                grid: {
                    top: 80,
                    bottom: 30,
                    left: 50,
                    right: 30
                },
                xAxis: {
                    type: 'category',
                    data: dates.length > 0 ? dates : ['暂无数据'],
                    axisLabel: { color: '#94a3b8', rotate: 30 }
                },
                yAxis: {
                    type: 'value',
                    name: '复习单词数',
                    nameTextStyle: { color: '#94a3b8' },
                    axisLabel: { color: '#94a3b8' },
                    splitLine: { lineStyle: { color: '#334155', type: 'dashed' } }
                },
                series: [{
                    name: '每日复习数量',
                    data: counts.length > 0 ? counts : [0],
                    type: 'line',
                    smooth: true,
                    itemStyle: { color: '#6366f1' },
                    areaStyle: {
                        color: new echarts.graphic.LinearGradient(0, 0, 0, 1, [
                            { offset: 0, color: 'rgba(99,102,241,0.8)' },
                            { offset: 1, color: 'rgba(99,102,241,0.1)' }
                        ])
                    },
                    label: {
                        show: true,
                        position: 'top',
                        color: '#f8fafc',
                        formatter: '{c}'
                    }
                }]
            });

            // 3. 渲染统计卡片（增强版）
            // 计算今日待复习数量 = 每日配额 - 今日已复习数量
            const todayReviewed = currentUser.value?.sessionState?.reviewedCount || 0;
            const dailyQuota = currentUser.value?.dailyQuota || 50;
            let todayRemaining = dailyQuota - todayReviewed;

            // 如果剩余数量小于0，设为0
            todayRemaining = Math.max(0, todayRemaining);

            // 如果词库单词总数少于剩余数量，则显示词库剩余单词数
            const totalWordsInDict = activeDictionary.value.length;
            const wordsRemainingInDict = totalWordsInDict - todayReviewed;
            if (wordsRemainingInDict < todayRemaining) {
                todayRemaining = Math.max(0, wordsRemainingInDict);
            }
            const stats = getLearningStatistics();
            const statsContainer = document.getElementById('stats-cards');
            if (statsContainer) {
                statsContainer.innerHTML = `
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; margin-bottom: 20px;">
                <div style="background: linear-gradient(135deg, #667eea, #764ba2); padding: 15px; border-radius: 10px; text-align: center; color: white;">
                    <div>总单词数</div>
                    <div style="font-size: 28px; font-weight: bold;">${stats.totalWords}</div>
                </div>
                <div style="background: linear-gradient(135deg, #f093fb, #f5576c); padding: 15px; border-radius: 10px; text-align: center; color: white;">
                    <div>已掌握</div>
                    <div style="font-size: 28px; font-weight: bold;">${stats.mastered}</div>
                </div>
               <div style="background: linear-gradient(135deg, #4facfe, #00f2fe); padding: 15px; border-radius: 10px; text-align: center; color: white;">
                   <div>今日待复习</div>
                   <div style="font-size: 28px; font-weight: bold;">${todayRemaining}</div>
               </div>
                <div style="background: linear-gradient(135deg, #43e97b, #38f9d7); padding: 15px; border-radius: 10px; text-align: center; color: white;">
                    <div>掌握率</div>
                    <div style="font-size: 28px; font-weight: bold;">${stats.retentionRate}%</div>
                </div>
            </div>
            <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 15px; margin-top: 15px;">
                <div style="background: #1e293b; padding: 15px; border-radius: 10px; text-align: center; color: white;">
                    <div>总复习次数</div>
                    <div style="font-size: 24px; font-weight: bold;">${dailyStats.totalReviewed}</div>
                </div>
                <div style="background: #1e293b; padding: 15px; border-radius: 10px; text-align: center; color: white;">
                    <div>日均复习</div>
                    <div style="font-size: 24px; font-weight: bold;">${dailyStats.averagePerDay}</div>
                </div>
                <div style="background: #1e293b; padding: 15px; border-radius: 10px; text-align: center; color: white;">
                    <div>单日最高</div>
                    <div style="font-size: 24px; font-weight: bold;">${dailyStats.bestDay}</div>
                </div>
            </div>
        `;
            }
        };

        const switchMode = (mode) => {
            currentMode.value = mode;
            if (mode === 'dashboard') {
                nextTick(() => { renderChart(); });
            }
        };

       const changeBuiltInDict = async () => {
    // 1. 切换词库引用
    if (selectedDictKey.value === 'custom') {
        activeDictionary.value = currentUser.value.customDicts;
    } else if (builtInDictionaries[selectedDictKey.value]) {
        activeDictionary.value = builtInDictionaries[selectedDictKey.value];
    }

    // 2. 关键修复：重置状态并立即重算队列
    if (currentUser.value) {
        currentUser.value.sessionState.reviewedCount = 0; 
    }
    isFinished.value = false;
    
    // 3. 必须调用此函数，它会根据 activeDictionary 重新筛选出该词库内“过期”的词
    // 并自动更新 currentQueue 和 currentIndex
    await syncSessionState(); 
};

        const handleFileUpload = async (event) => {
            const file = event.target.files[0];
            if (!file) return;

            const reader = new FileReader();
            reader.onload = async (e) => {
                const text = e.target.result.replace(/^\uFEFF/, '');
                const lines = text.split('\n').filter(line => line.trim());
                if (lines.length === 0) return;

                const header = lines[0].toLowerCase();
                const isAdvancedFormat = header.includes('english') && header.includes('chinese');
                const dataLines = isAdvancedFormat ? lines.slice(1) : lines;

                const customDict = dataLines.map(line => {
                    if (isAdvancedFormat) {
                        const cols = line.split(',');
                        if (cols.length >= 3) return { id: `custom_${cols[2].trim()}`, spelling: cols[2].trim(), phonetic: cols[3] ? cols[3].trim() : '', meaning: cols[1].trim() };
                    } else {
                        const commaIndex = line.indexOf(',');
                        if (commaIndex === -1) return null;
                        const sp = line.slice(0, commaIndex).trim();
                        return { id: `custom_${sp}`, spelling: sp, phonetic: '', meaning: line.slice(commaIndex + 1).replace(/^"|"$/g, '').trim() };
                    }
                    return null;
                }).filter(item => item !== null && item.spelling);

                if (customDict.length > 0) {
                    currentUser.value.customDicts = customDict;
                    await saveUserContext();

                    activeDictionary.value = customDict;
                    selectedDictKey.value = 'custom';
                    
                    // 【修改点6】自定义词库上传后也重置计数
                    currentUser.value.sessionState.reviewedCount = 0;
                    isFinished.value = false;
                    
                    loadUserData();
                    alert(`成功为当前账号导入 ${customDict.length} 个专有单词！`);
                } else {
                    alert('未发现有效数据，请检查 CSV 格式。');
                }
            };
            reader.readAsText(file);
        };

        onMounted(() => { });

        return {
            currentWord, showMeaning, isFinished, progress, currentMode, currentUser, authForm,
            selectedDictKey, submit, switchMode, changeBuiltInDict, handleFileUpload, login, register, logout
        };
    }
}).mount('#app');