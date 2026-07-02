package com.opencode.analytics.codeusage.dao;

import org.apache.ibatis.annotations.Param;

public interface SchemaMigrationMapper {
  int countColumn(@Param("table") String table, @Param("column") String column);

  void addEventTypeColumn();
}
