package com.opencode.analytics.codeusage.dao;

import com.opencode.analytics.codeusage.dao.model.CodeUsageEventRecord;
import com.opencode.analytics.codeusage.dao.model.CodeUsageFileRecord;
import com.opencode.analytics.codeusage.dto.UserUsageSummary;
import java.sql.Timestamp;
import java.util.List;
import org.apache.ibatis.annotations.Param;

public interface CodeUsageMapper {
  int insertEvent(CodeUsageEventRecord event);

  int insertFile(CodeUsageFileRecord file);

  List<UserUsageSummary> selectSummary(@Param("from") Timestamp from, @Param("to") Timestamp to);
}
