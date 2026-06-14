/**
 * 基于用户反馈计算下一个复习周期状态
 * @param {Object} status - 当前词汇的记忆状态
 * @param {string} response - 用户反馈: '遗忘' | '模糊' | '熟悉'
 * @returns {Object} 更新后的记忆状态
 */
function calculateNextReview(status, response) {
    // 确保初始状态结构的完整性
    if (!status) {
        status = { reviewCount: 0, interval: 0, easeFactor: 2.5, nextReviewAt: 0 };
    }

    if (response === '遗忘') {
        status.reviewCount = 0;
        status.interval = 0;
        status.easeFactor = Math.max(1.3, status.easeFactor - 0.8);
    } else if (response === '模糊') {
        status.reviewCount = 0;
        status.interval = 0;
        status.easeFactor = Math.max(1.3, status.easeFactor - 0.15);
    } else if (response === '熟悉') {
        if (status.reviewCount === 0) {
            status.interval = 1;
        } else if (status.reviewCount === 1) {
            status.interval = 6;
        } else {
            status.interval = Math.round(status.interval * status.easeFactor);
        }
        status.reviewCount++;
        status.easeFactor += 0.1;
    }

    const nextDate = new Date();
    nextDate.setDate(nextDate.getDate() + status.interval);
    status.nextReviewAt = nextDate.getTime();
    
    return status;
}