function getTableConfig(tableParam) {
    const table = tableParam === 'fs_contents' ? 'fs_contents' : 'fs_news';
    const whereClause = table === 'fs_contents' 
        ? "published = 1" 
        : "published = 1 AND (redirect IS NULL OR redirect = '')";
    return { table, whereClause };
}

function getArticleUrl(row, table) {
    if (table === 'fs_contents') {
        return `https://suachualaptop24h.com/ct-${row.alias}.html`;
    } else {
        const cat = row.category_alias || 'tin-tuc';
        const tAlias = row.alias || 'bai-viet';
        return `https://suachualaptop24h.com/${cat}/${tAlias}-n${row.id}.html`;
    }
}

function getEditUrl(row, table) {
    if (table === 'fs_contents') {
        return `https://suachualaptop24h.com/admin_suachualaptop3fwA/index.php?module=contents&view=contents&task=edit&id=${row.id}&page=1`;
    } else {
        return `https://suachualaptop24h.com/admin_suachualaptop3fwA/index.php?module=news&view=news&task=edit&id=${row.id}&page=1`;
    }
}

function getCreatedDate(row) {
    if (typeof row.created_time === 'object' && row.created_time instanceof Date) {
        return row.created_time.toLocaleString('vi-VN');
    }
    return new Date(row.created_time * 1000).toLocaleString('vi-VN');
}

module.exports = {
    getTableConfig,
    getArticleUrl,
    getEditUrl,
    getCreatedDate
};
